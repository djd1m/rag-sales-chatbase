import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { mkdtemp, readdir, copyFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import Redis from 'ioredis';
import { createPool, type Pool } from '../packages/db/src/index';
import { migrate } from '../packages/db/src/migrate';
import { openVerifiedPaymentIntent, applyVerifiedPayment } from '../packages/db/src/payments';
import { readAnswerAllowance } from '../packages/db/src/answer-entitlements';
import { chargeAnswerQuota } from '../packages/db/src/answers';
import { createStudioInvite, acceptStudioInvite } from '../packages/db/src/studio';
import { requestErasure, eraseAccount } from '../packages/db/src/erasure';
import { ANSWER_TERMS_VERSION, loadCeilings, moscowDay, moscowMonth, type Ceilings } from '../packages/rag/src/index';
import { AuthService } from '../apps/web/src/server/auth';
import { PgAuthStore } from '../apps/web/src/server/auth-store';
import { allowMutation } from '../apps/web/src/server/rate-limit';
import { createCabinetDependencies } from '../apps/web/src/server/cabinet-deps';
import { createOwnerAskHandler } from '../apps/web/src/server/cabinet-handler';
import { createWidgetAskDependencies } from '../apps/web/src/server/widget-ask-deps';
import { createWidgetAskHandler } from '../apps/web/src/server/widget-ask-handler';
import { createWidgetConfigHandler, createWidgetEventHandler } from '../apps/web/src/server/widget-handler';
import { ensureTestDatabase } from '../scripts/test-db.mjs';
import { environment } from './fixtures/environment';
import { answerHarness, fakeAnswerGateway, MODELS } from './fixtures/fake-answer-gateway';
import { vectorFor } from './fixtures/fake-embeddings';
import { waitForAccountLockWaiters } from './fixtures/postgres-lock-barrier';

const databaseUrl = process.env.DATABASE_URL;
const redisUrl = process.env.REDIS_URL;
const PUBLIC = 'https://sufler.test.invalid', HOST = 'https://shop.example';
const MATERIAL = 'Прайс: доставка по Москве от 350 ₽, самовывоз со склада бесплатно.';
const QUESTION = 'Сколько стоит доставка?';
const DAY = 86_400_000;
type Owner = { accountId: string; email: string; token: string; sessionHash: string };

describe.skipIf(!databaseUrl || !redisUrl)('purchased answer credits on real PostgreSQL and ordinary handlers', () => {
  let pool: Pool, auth: AuthService;
  const redis = new Redis(redisUrl ?? 'redis://invalid', { lazyConnect: true, maxRetriesPerRequest: 1 });
  const schema = 'paid_answers_' + randomBytes(8).toString('hex');
  const secret = randomBytes(32).toString('hex');
  const ceilings = loadCeilings(environment());
  beforeAll(async () => {
    if (!databaseUrl || !new URL(databaseUrl).pathname.endsWith('_test')) throw Error('isolated test database required');
    await ensureTestDatabase(databaseUrl);
    pool = createPool(databaseUrl, schema);
    await pool.query('CREATE SCHEMA ' + schema);
    await migrate(pool);
    await redis.ping();
    auth = new AuthService(new PgAuthStore(pool), secret);
  }, 60_000);
  afterAll(async () => { redis.disconnect(); if (pool) { await pool.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE'); await pool.end(); } });

  async function owner(): Promise<Owner> {
    const email = randomUUID() + '@example.invalid', token = randomBytes(32).toString('base64url');
    const accountId = (await pool.query('INSERT INTO account(email,password_hash,email_verified_at) VALUES($1,$2,now()) RETURNING id', [email, 'x'])).rows[0].id as string;
    const sessionHash = auth.tokenHash(token);
    await pool.query("INSERT INTO session(account_id,token_hash,ip_prefix,expires_at) VALUES($1,$2,'198.51.100.0/24',now()+interval '1 day')", [accountId, sessionHash]);
    return { accountId, email, token, sessionHash };
  }
  async function pendingPurchase(a: Owner, plan: 'nobadge' | 'studio' = 'studio') {
    const opened = await openVerifiedPaymentIntent(pool, { ...a, plan, idempotencyKey: randomUUID(),
      purchaseTermsVersion: ANSWER_TERMS_VERSION, offerVersion: 'V1', offer: { version: 'V1', digest: 'a'.repeat(64) },
      shop: 'test:123', fiscal: { vat_code: 1, payment_mode: 'full_payment', payment_subject: 'service' },
      publicOrigin: PUBLIC, description: 'Test purchase' });
    if (opened.kind !== 'created') throw Error('purchase: ' + opened.kind);
    const id = randomUUID();
    const event = { provider: 'yookassa' as const, eventKey: 'payment_succeeded:' + id, payloadSha256: 'b'.repeat(64),
      payment: { id, orderId: opened.intent.id, amountMinor: opened.intent.price_minor, feeMinor: 0, shop: 'test:123', paidAt: new Date().toISOString() } };
    return { intentId: opened.intent.id, event };
  }
  async function purchase(a: Owner, plan: 'nobadge' | 'studio' = 'studio') {
    const pending = await pendingPurchase(a, plan);
    expect(await applyVerifiedPayment(pool, pending.event)).toMatchObject({ applied: true, plan });
    return pending;
  }
  async function bot(a: Owner) {
    const key = randomBytes(16).toString('base64url');
    const id = (await pool.query("INSERT INTO bot(account_id,status,public_key,company_name,contact) VALUES($1,'active',$2,'Колос','+7 900 000-00-00') RETURNING id", [a.accountId, key])).rows[0].id as string;
    await pool.query('INSERT INTO allowed_origin(bot_id,origin) VALUES($1,$2)', [id, HOST]);
    const source = (await pool.query("INSERT INTO source(bot_id,kind,root_url,status) VALUES($1,'site','https://shop.example/','ready') RETURNING id", [id])).rows[0].id;
    const page = (await pool.query("INSERT INTO page(bot_id,source_id,url_or_page,title,content_hash) VALUES($1,$2,'https://shop.example/price','Цены',$3) RETURNING id", [id, source, createHash('sha256').update(id).digest('hex')])).rows[0].id;
    await pool.query("INSERT INTO chunk(bot_id,source_id,page_id,ordinal,context_path,text,token_count,embedding) VALUES($1,$2,$3,0,'Цены',$4,20,$5::vector)", [id, source, page, MATERIAL, '[' + vectorFor(MATERIAL).join(',') + ']']);
    await pool.query('UPDATE bot SET answers_verified_at=now() WHERE id=$1', [id]);
    return { id, key };
  }
  function wire(limits: Ceilings = ceilings) {
    const gateway = fakeAnswerGateway(() => ({ status: 'answered', text: 'Доставка по Москве — от 350 ₽.', citations: ['F1'] }));
    gateway.vector = () => vectorFor(MATERIAL);
    const h = answerHarness(gateway);
    const rateSecret=randomBytes(32).toString('hex');
    const common = { pool, ceilings: limits, publicOrigin: PUBLIC, client: h.client, models: MODELS, spend: h.spend,
      allowMutation: (ip: string, accountId?: string) => allowMutation(redis,ip,rateSecret,accountId), log: () => {} };
    const cabinet = createCabinetDependencies({ ...common, authenticate: token => auth.authenticate(token), enqueue: async () => { throw Error('answer must not enqueue'); } });
    const widget = createWidgetAskDependencies({ ...common, secret });
    const askOwner = createOwnerAskHandler(cabinet), askWidget = createWidgetAskHandler(widget);
    const config = createWidgetConfigHandler(widget), recordEvent = createWidgetEventHandler(widget);
    const headers = { origin: HOST, 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.23' };
    return { h,
      owner: (a: Owner, b: { id: string }) => askOwner(new Request(`${PUBLIC}/api/bots/${b.id}/ask`, { method: 'POST', headers: { ...headers, origin: PUBLIC, cookie: '__Host-n6_session=' + a.token }, body: JSON.stringify({ question: QUESTION }) }), b.id),
      visitor: async (b: { key: string }) => {
        const response = await config(new Request(`${PUBLIC}/w/v1/config?bot=${b.key}`, { headers }));
        expect(response.status).toBe(200);
        const token = (await response.json()).data.visitor_session as string;
        expect((await recordEvent(new Request(`${PUBLIC}/w/v1/event`, { method: 'POST', headers, body: JSON.stringify({ bot: b.key, visitor_session: token, type: 'badge_impression' }) }))).status).toBe(204);
        return Object.assign(() => askWidget(new Request(`${PUBLIC}/w/v1/ask?bot=${b.key}`, { method: 'POST', headers, body: JSON.stringify({ visitor_session: token, question: QUESTION }) })), { sessionId: token.split('.')[0]! });
      }
    };
  }
  const grants = async (accountId: string) => (await pool.query('SELECT intent_id,granted,used,available_at,expires_at,revoked_at FROM paid_answer_grant WHERE account_id=$1 ORDER BY created_at,id', [accountId])).rows;
  const balance = (a: Owner, b?: { id: string }) => readAnswerAllowance(pool, ceilings, { accountId: a.accountId, ...(b ? { botId: b.id } : {}) });
  const day = async () => moscowDay((await pool.query('SELECT clock_timestamp() AS now')).rows[0].now);
  async function counter(scope: string, key: string, period: string, used: number) {
    await pool.query('INSERT INTO quota_counter(scope,scope_key,period,used) VALUES($1,$2,$3,$4) ON CONFLICT(scope,scope_key,period) DO UPDATE SET used=excluded.used', [scope, key, period, used]);
  }
  it('shared studio credit admits one concurrent owner and visitor question', async () => {
    const a = await owner(); await purchase(a);
    const bots = await Promise.all([bot(a), bot(a)]), w = wire();
    await pool.query('UPDATE paid_answer_grant SET used=granted-1 WHERE account_id=$1', [a.accountId]);
    const visitors = await Promise.all(Array.from({ length: 10 }, (_, i) => w.visitor(bots[i % 2]!)));
    const before = Number((await pool.query("SELECT COALESCE(sum(used),0) AS n FROM quota_counter WHERE scope='global_answers' AND period=$1", [await day()])).rows[0].n);
    const responses = await Promise.all([...visitors.map(ask => ask()), ...Array.from({ length: 10 }, (_, i) => w.owner(a, bots[i % 2]!))]);
    expect(responses.filter(r => r.status === 200)).toHaveLength(1);
    expect(responses.filter(r => r.status === 429)).toHaveLength(19);
    for (const response of responses.filter(r => r.status===429)) expect(await response.json()).toMatchObject({error:{code:'limit'}});
    expect(w.h.gateway.embeds).toHaveLength(1); expect(w.h.gateway.chats).toHaveLength(1);
    expect((await balance(a))?.paid).toMatchObject({ granted: 15000, used: 15000, remaining: 0 });
    expect((await grants(a.accountId))).toHaveLength(1);
    expect(Number((await pool.query("SELECT sum(used) AS n FROM quota_counter WHERE scope='bot_day_answers' AND scope_key=ANY($1::text[])", [bots.map(b => b.id)])).rows[0].n)).toBe(1);
    expect(Number((await pool.query("SELECT used AS n FROM quota_counter WHERE scope='global_answers' AND period=$1", [await day()])).rows[0].n)).toBe(before + 1);
    const exhausted = wire(); expect((await exhausted.owner(a, bots[0]!)).status).toBe(429);
    expect(exhausted.h.gateway.embeds).toHaveLength(0); expect(exhausted.h.gateway.chats).toHaveLength(0);
    expect((await balance(a, bots[0]))?.paid).toEqual((await balance(a, bots[1]))?.paid);
  });

  it('global refusal rolls back purchased credit and narrower counters', async () => {
    const a = await owner(); await purchase(a); const b = await bot(a), w = wire();
    const period = await day();
    const previous = (await pool.query("SELECT used FROM quota_counter WHERE scope='global_answers' AND scope_key='all' AND period=$1", [period])).rows[0]?.used ?? 0;
    await counter('global_answers', 'all', period, ceilings.global_answers!);
    try {
      const ask = await w.visitor(b); expect((await ask()).status).toBe(429);
      expect((await balance(a))?.paid?.used).toBe(0);
      expect((await pool.query("SELECT used FROM quota_counter WHERE scope_key=$1 AND scope='bot_day_answers'", [b.id])).rows).toEqual([]);
      expect(w.h.gateway.embeds).toHaveLength(0); expect(w.h.gateway.chats).toHaveLength(0);
      expect((await pool.query("SELECT used FROM quota_counter WHERE scope='global_answers' AND scope_key='all' AND period=$1", [period])).rows[0].used).toBe(ceilings.global_answers);
    } finally { await counter('global_answers', 'all', period, previous); }
  });

  it.each(['visitor_answers','ip_answers','bot_day_answers'] as const)('%s refusal leaves purchased credits and other counters untouched', async scope => {
    const a=await owner(); await purchase(a); const b=await bot(a), w=wire(), ask=await w.visitor(b);
    const key=scope==='visitor_answers'?ask.sessionId:scope==='ip_answers'?'198.51.100.0/24':b.id;
    const limit=scope==='bot_day_answers'?ceilings['bot_day_answers:paid']!:ceilings[scope]!;
    const period=await day();
    const old=(await pool.query('SELECT used FROM quota_counter WHERE scope=$1 AND scope_key=$2 AND period=$3',[scope,key,period])).rows[0]?.used;
    await counter(scope,key,period,limit);
    const before=(await pool.query('SELECT * FROM quota_counter ORDER BY scope,scope_key,period')).rows;
    try {
      expect((await ask()).status).toBe(429);
      expect((await balance(a))?.paid?.used).toBe(0);
      expect((await pool.query('SELECT * FROM quota_counter ORDER BY scope,scope_key,period')).rows).toEqual(before);
      expect(w.h.gateway.embeds).toHaveLength(0); expect(w.h.gateway.chats).toHaveLength(0);
    } finally {
      if(old===undefined) await pool.query('DELETE FROM quota_counter WHERE scope=$1 AND scope_key=$2 AND period=$3',[scope,key,period]);
      else await counter(scope,key,period,old);
    }
  });

  it('renewal and a concurrent debit conserve all purchased and used questions', async () => {
    const a=await owner(); await purchase(a,'nobadge'); const b=await bot(a), w=wire();
    await pool.query('UPDATE paid_answer_grant SET used=granted-1 WHERE account_id=$1',[a.accountId]);
    const [answer]=await Promise.all([w.owner(a,b),purchase(a,'nobadge')]);
    expect(answer.status).toBe(200);
    expect((await balance(a))?.paid).toMatchObject({granted:6000,used:3000,remaining:3000});
    expect(w.h.gateway.embeds).toHaveLength(1); expect(w.h.gateway.chats).toHaveLength(1);
  });

  it('early renewal carries live credits without reviving expired grants', async () => {
    const a = await owner(); const first = await purchase(a, 'nobadge');
    await pool.query('UPDATE paid_answer_grant SET used=123 WHERE intent_id=$1', [first.intentId]);
    const firstExpiry = (await grants(a.accountId))[0]!.expires_at as Date;
    await purchase(a, 'nobadge');
    const renewed = await grants(a.accountId);
    expect(renewed.map(g => g.used).sort((a: number,b: number) => a-b)).toEqual([0,123]);
    expect(renewed.every(g => g.expires_at.getTime() === firstExpiry.getTime() + 30 * DAY)).toBe(true);
    expect((await balance(a))?.paid).toMatchObject({ granted: 6000, used: 123, remaining: 5877 });
    await pool.query("UPDATE paid_answer_grant SET available_at=now()-interval '61 days',expires_at=now()-interval '1 day' WHERE account_id=$1", [a.accountId]);
    await pool.query("UPDATE account SET plan_paid_until=now()-interval '1 day' WHERE id=$1", [a.accountId]);
    const expired = await grants(a.accountId); await purchase(a, 'nobadge');
    const after = await grants(a.accountId);
    for (const old of expired) expect(after.find(g => g.intent_id===old.intent_id)).toEqual(old);
    expect((await balance(a))?.paid).toMatchObject({ granted: 3000, used: 0, remaining: 3000 });
  });

  it('studio upgrade adds fifteen thousand credits without resetting usage', async () => {
    const a = await owner(); await purchase(a, 'nobadge');
    await pool.query('UPDATE paid_answer_grant SET used=777 WHERE account_id=$1', [a.accountId]);
    await purchase(a, 'studio');
    expect(await balance(a)).toMatchObject({ kind: 'paid_credits', scope: 'account', plan: 'studio', paid: { granted: 18000, used: 777, remaining: 17223 } });
    expect((await grants(a.accountId)).map(g => g.granted).sort((a: number,b: number) => a-b)).toEqual([3000,15000]);
  });

  it('calendar crossing preserves paid balance and resets only free monthly usage', async () => {
    const a = await owner(); await purchase(a, 'nobadge'); const paidBot = await bot(a);
    const f = await owner(), freeBot = await bot(f);
    const periods = (await pool.query("SELECT to_char(now() AT TIME ZONE 'Europe/Moscow','YYYY-MM') AS current,to_char((now() AT TIME ZONE 'Europe/Moscow')-interval '1 month','YYYY-MM') AS previous")).rows[0];
    await counter('bot_month_answers', freeBot.id, periods.previous, 300);
    await counter('bot_month_answers', paidBot.id, periods.previous, 3000);
    await pool.query("UPDATE paid_answer_grant SET available_at=date_trunc('month',now())-interval '1 day',used=1000 WHERE account_id=$1", [a.accountId]);
    expect((await balance(f, freeBot))?.monthly).toMatchObject({ used: 0, remaining: 300 });
    const w=wire(); expect((await w.owner(f,freeBot)).status).toBe(200); expect((await w.owner(a,paidBot)).status).toBe(200);
    expect((await balance(a))?.paid).toMatchObject({ granted:3000,used:1001,remaining:1999 });
    expect((await balance(f,freeBot))?.monthly).toMatchObject({ used:1,remaining:299 });
    expect((await pool.query("SELECT used FROM quota_counter WHERE scope='bot_month_answers' AND scope_key=$1 AND period=$2", [freeBot.id,periods.previous])).rows[0].used).toBe(300);
    expect((await pool.query("SELECT used FROM quota_counter WHERE scope='bot_month_answers' AND scope_key=$1 AND period=$2", [paidBot.id,periods.current])).rows).toEqual([]);
  });

  it('expiry is rechecked after a real account-lock wait without watchdog cleanup', async () => {
    const a=await owner(); await purchase(a,'nobadge'); const b=await bot(a), w=wire();
    await counter('bot_month_answers',b.id,moscowMonth(new Date()),300);
    const blocker=await pool.connect(); let pending:Promise<Response>|undefined;
    try {
      await blocker.query('BEGIN'); await blocker.query('SELECT id FROM account WHERE id=$1 FOR NO KEY UPDATE',[a.accountId]);
      const pid=Number((await blocker.query('SELECT pg_backend_pid() AS pid')).rows[0].pid);
      pending=w.owner(a,b); await waitForAccountLockWaiters(pool,pid);
      const expired=(await blocker.query('SELECT clock_timestamp() AS now')).rows[0].now;
      await blocker.query('UPDATE account SET plan_paid_until=$2 WHERE id=$1',[a.accountId,expired]);
      await blocker.query('UPDATE paid_answer_grant SET expires_at=$2 WHERE account_id=$1',[a.accountId,expired]);
      await blocker.query('COMMIT');
      expect((await pending).status).toBe(429);
      expect((await grants(a.accountId))[0]!.used).toBe(0);
      expect((await balance(a,b))?.kind).toBe('free_month');
      expect(w.h.gateway.embeds).toHaveLength(0); expect(w.h.gateway.chats).toHaveLength(0);
    } finally { await blocker.query('ROLLBACK'); blocker.release(); if(pending) await pending; }
  });

  it('transferred bots consume the recipient pool and former owners cannot spend it', async () => {
    const studio=await owner(), client=await owner(); await purchase(studio); await purchase(client,'nobadge');
    const b=await bot(studio), w=wire(); expect((await w.owner(studio,b)).status).toBe(200);
    const invite=await createStudioInvite(pool,{studioAccountId:studio.accountId,botId:b.id,email:client.email});
    if(invite.kind!=='created') throw Error(invite.kind);
    expect(await acceptStudioInvite(pool,{token:invite.token,clientAccountId:client.accountId,ipPrefix:'203.0.113.0/24'})).toMatchObject({kind:'accepted'});
    expect((await w.owner(studio,b)).status).toBe(404);
    expect((await w.owner(client,b)).status).toBe(200);
    expect((await (await w.visitor(b))()).status).toBe(200);
    expect((await balance(studio))?.paid?.used).toBe(1);
    expect((await balance(client))?.paid?.used).toBe(2);
    expect(await balance(studio,b)).toBeNull();
  });

  it('transfer queued ahead of an answer makes that answer debit the new owner', async () => {
    const studio=await owner(), client=await owner(); await purchase(studio); await purchase(client,'nobadge');
    const b=await bot(studio), w=wire(), ask=await w.visitor(b);
    const invite=await createStudioInvite(pool,{studioAccountId:studio.accountId,botId:b.id,email:client.email});
    if(invite.kind!=='created') throw Error(invite.kind);
    const blocker=await pool.connect(); let transfer:ReturnType<typeof acceptStudioInvite>|undefined, answer:Promise<Response>|undefined;
    try {
      await blocker.query('BEGIN');
      // Both contenders must queue on the former owner, regardless of UUID sort order.
      await blocker.query('SELECT id FROM account WHERE id=$1 FOR NO KEY UPDATE',[studio.accountId]);
      const pid=Number((await blocker.query('SELECT pg_backend_pid() AS pid')).rows[0].pid);
      transfer=acceptStudioInvite(pool,{token:invite.token,clientAccountId:client.accountId,ipPrefix:'203.0.113.0/24'});
      await waitForAccountLockWaiters(pool,pid);
      answer=ask();
      await waitForAccountLockWaiters(pool,pid,2);
      await blocker.query('COMMIT');
      expect(await transfer).toMatchObject({kind:'accepted'}); expect((await answer).status).toBe(200);
      expect((await balance(studio))?.paid?.used).toBe(0); expect((await balance(client))?.paid?.used).toBe(1);
      expect(w.h.gateway.embeds).toHaveLength(1); expect(w.h.gateway.chats).toHaveLength(1);
    } finally { await blocker.query('ROLLBACK'); blocker.release(); if(transfer) await transfer; if(answer) await answer; }
  });

  it('erasure refuses new admissions and removes private grants while keeping financial records', async () => {
    const a=await owner(), bought=await purchase(a); const b=await bot(a), w=wire();
    const visitor=await w.visitor(b);
    expect(await requestErasure(pool,a.accountId)).toMatchObject({kind:'accepted'});
    expect((await w.owner(a,b)).status).toBe(404); expect((await visitor()).status).toBe(404);
    expect(w.h.gateway.embeds).toHaveLength(0); expect(w.h.gateway.chats).toHaveLength(0);
    expect(await applyVerifiedPayment(pool,bought.event)).toMatchObject({applied:false,reason:'duplicate'});
    expect(await eraseAccount(pool,a.accountId)).toMatchObject({kind:'erased'});
    expect(await grants(a.accountId)).toEqual([]);
    expect((await pool.query('SELECT status FROM account WHERE id=$1',[a.accountId])).rows[0].status).toBe('deleted');
    expect((await pool.query('SELECT amount_minor FROM payment WHERE provider_payment_id=$1',[bought.event.payment.id])).rows).toEqual([{amount_minor:999000}]);
    expect(await balance(a)).toBeNull();
  });

  it('erasure queued first refuses a waiting paid answer and reconciles a first-delivery package payment', async () => {
    const a=await owner(); await purchase(a,'nobadge');
    const b=await bot(a), w=wire(), ask=await w.visitor(b);
    const renewal=await pendingPurchase(a,'nobadge');
    const before=await grants(a.accountId);
    expect((await balance(a))?.paid).toMatchObject({granted:3000,used:0,remaining:3000});
    expect((await pool.query('SELECT id FROM payment WHERE intent_id=$1',[renewal.intentId])).rows).toEqual([]);
    const blocker=await pool.connect();
    let erasure:ReturnType<typeof requestErasure>|undefined, payment:ReturnType<typeof applyVerifiedPayment>|undefined, answer:Promise<Response>|undefined;
    try {
      await blocker.query('BEGIN');
      await blocker.query('SELECT id FROM account WHERE id=$1 FOR NO KEY UPDATE',[a.accountId]);
      const pid=Number((await blocker.query('SELECT pg_backend_pid() AS pid')).rows[0].pid);
      erasure=requestErasure(pool,a.accountId);
      await waitForAccountLockWaiters(pool,pid);
      payment=applyVerifiedPayment(pool,renewal.event);
      answer=ask();
      await waitForAccountLockWaiters(pool,pid,3);
      expect(w.h.gateway.embeds).toHaveLength(0); expect(w.h.gateway.chats).toHaveLength(0);
      await blocker.query('COMMIT');
      expect(await erasure).toMatchObject({kind:'accepted'});
      expect(await payment).toEqual({applied:false,reason:'account_erasing'});
      expect((await answer).status).toBe(404);
      expect((await pool.query('SELECT status,plan,plan_source,answer_entitlement_mode,plan_paid_until FROM account WHERE id=$1',[a.accountId])).rows[0])
        .toEqual({status:'erasing',plan:'nobadge',plan_source:'payment',answer_entitlement_mode:'paid_credits',plan_paid_until:before[0]!.expires_at});
      expect(await balance(a,b)).toBeNull(); expect(await balance(a)).toBeNull();
      expect(await grants(a.accountId)).toEqual(before);
      expect((await pool.query("SELECT used FROM quota_counter WHERE scope_key=ANY($1::text[])",[[b.id,ask.sessionId]])).rows).toEqual([]);
      expect(w.h.gateway.embeds).toHaveLength(0); expect(w.h.gateway.chats).toHaveLength(0);
      expect((await pool.query('SELECT status FROM payment_intent WHERE id=$1',[renewal.intentId])).rows[0].status).toBe('reconciliation_required');
      expect((await pool.query('SELECT needs_review,review_reason,amount_minor FROM payment WHERE intent_id=$1',[renewal.intentId])).rows)
        .toEqual([{needs_review:true,review_reason:'account_erasing',amount_minor:199000}]);
      expect((await pool.query('SELECT intent_id FROM purchase_mail_delivery WHERE intent_id=$1',[renewal.intentId])).rows).toEqual([]);
      expect(await eraseAccount(pool,a.accountId)).toMatchObject({kind:'erased'});
      expect(await grants(a.accountId)).toEqual([]);
      expect((await pool.query('SELECT needs_review,review_reason,amount_minor FROM payment WHERE provider_payment_id=$1',[renewal.event.payment.id])).rows)
        .toEqual([{needs_review:true,review_reason:'account_erasing',amount_minor:199000}]);
    } finally {
      await blocker.query('ROLLBACK'); blocker.release();
      await Promise.all([erasure,payment,answer].filter(p=>p!==undefined));
    }
  });

  it('account allowance reads work without bots and do not aggregate free monthly limits', async () => {
    const paid=await owner(); await purchase(paid); const free=await owner();
    expect(await balance(paid)).toMatchObject({kind:'paid_credits',scope:'account',paid:{granted:15000,used:0,remaining:15000},monthly:null});
    expect(await balance(free)).toMatchObject({kind:'free_month',scope:'bot',paid:null,monthly:null});
    const foreign=await bot(free); expect(await balance(paid,foreign)).toBeNull();
    await pool.query('DELETE FROM paid_answer_grant WHERE account_id=$1',[paid.accountId]);
    expect(await balance(paid)).toMatchObject({kind:'paid_credits',paid:{remaining:0}});
    const b=await bot(paid);
    expect(await chargeAnswerQuota(pool,ceilings,{mode:'owner',botId:b.id,accountId:paid.accountId})).toEqual({granted:false,scope:'paid_answer_credits'});
  });

  it('migration preserves legacy monthly and indefinite operator rights', async () => {
    const oldSchema='paid_migrate_'+randomBytes(8).toString('hex'), old=createPool(databaseUrl!,oldSchema);
    const directory=await mkdtemp(path.join(tmpdir(),'paid-legacy-'));
    try {
      const source=path.resolve('packages/db/migrations');
      for(const file of await readdir(source)) if(/^\d+_.*\.sql$/.test(file)&&Number(file.slice(0,3))<=17) await copyFile(path.join(source,file),path.join(directory,file));
      await old.query('CREATE SCHEMA '+oldSchema); await migrate(old,directory);
      const accounts=(await old.query("INSERT INTO account(email,password_hash,plan,plan_source,plan_paid_until) VALUES('payment@example.invalid','x','nobadge','payment',now()+interval '10 days'),('operator@example.invalid','x','studio','operator',NULL),('legacy@example.invalid','x','studio','none',NULL) RETURNING id,plan,plan_source,plan_paid_until")).rows;
      const legacy=accounts[0]!;
      const intent=(await old.query("INSERT INTO payment_intent(account_id,plan,price_minor,idempotency_key,checkout_snapshot,provider_payment_id) VALUES($1,'nobadge',99000,'old-key',$2,'old-provider-id') RETURNING *",[legacy.id,{email:'payment@example.invalid',serializedBody:'old body'}])).rows[0];
      const periods=(await old.query("SELECT to_char(now() AT TIME ZONE 'Europe/Moscow','YYYY-MM') AS current,to_char((now() AT TIME ZONE 'Europe/Moscow')-interval '1 month','YYYY-MM') AS previous")).rows[0];
      const monthlyLimit=ceilings['bot_month_answers:paid']!;
      expect(monthlyLimit).toBe(3000);
      const bots=(await old.query("INSERT INTO bot(account_id,status,public_key,company_name) SELECT id,'active',left(replace(id::text,'-',''),22),'Legacy' FROM account RETURNING id,account_id")).rows;
      for(const b of bots) await old.query("INSERT INTO quota_counter(scope,scope_key,period,used) VALUES('bot_month_answers',$1,$2,$3),('bot_month_answers',$1,$4,137)",[b.id,periods.current,monthlyLimit-1,periods.previous]);
      await migrate(old);
      expect((await old.query('SELECT id,plan,plan_source,plan_paid_until FROM account ORDER BY id')).rows).toEqual([...accounts].sort((a,b)=>a.id.localeCompare(b.id)));
      expect((await old.query('SELECT answer_entitlement_mode FROM account')).rows).toEqual(accounts.map(()=>({answer_entitlement_mode:'legacy_month'})));
      expect((await old.query('SELECT * FROM payment_intent WHERE id=$1',[intent.id])).rows[0]).toMatchObject({...intent,answer_terms_version:'legacy-calendar-v1',answer_questions:null,paid_days:30});
      for(const a of accounts) {
        const b=bots.find(b=>b.account_id===a.id)!;
        expect(await readAnswerAllowance(old,ceilings,{accountId:a.id})).toMatchObject({kind:'legacy_month',scope:'bot',plan:a.plan,planSource:a.plan_source,paid:null,monthly:null});
        expect(await readAnswerAllowance(old,ceilings,{accountId:a.id,botId:b.id})).toMatchObject({kind:'legacy_month',scope:'bot',plan:a.plan,planSource:a.plan_source,paid:null,
          monthly:{limit:monthlyLimit,used:monthlyLimit-1,remaining:1,entitlementEndsAt:a.plan_paid_until?.toISOString()??null}});
        expect(await chargeAnswerQuota(old,ceilings,{mode:'owner',accountId:a.id,botId:b.id})).toEqual({granted:true});
        expect(await chargeAnswerQuota(old,ceilings,{mode:'owner',accountId:a.id,botId:b.id})).toEqual({granted:false,scope:'bot_month_answers'});
        expect((await readAnswerAllowance(old,ceilings,{accountId:a.id,botId:b.id}))?.monthly).toMatchObject({limit:monthlyLimit,used:monthlyLimit,remaining:0});
        expect((await old.query("SELECT period,used FROM quota_counter WHERE scope='bot_month_answers' AND scope_key=$1 ORDER BY period",[b.id])).rows)
          .toEqual([{period:periods.previous,used:137},{period:periods.current,used:monthlyLimit}]);
        expect((await old.query("SELECT used FROM quota_counter WHERE scope='bot_day_answers' AND scope_key=$1",[b.id])).rows).toEqual([{used:1}]);
      }
      expect((await old.query('SELECT * FROM paid_answer_grant')).rows).toEqual([]);
    } finally { await old.query('DROP SCHEMA IF EXISTS '+oldSchema+' CASCADE'); await old.end(); await rm(directory,{recursive:true,force:true}); }
  });
});

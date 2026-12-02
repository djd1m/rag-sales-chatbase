// Existing provider trust, attestation and retry-deadline regressions.
// Same production handlers and adapter; distinct PostgreSQL schema and local provider server.
import { describe, expect, it, vi } from 'vitest';
import { createYooKassaProvider } from '../apps/web/src/server/payments/yookassa';
import { SECRET, SHOP_ID, startFakeYooKassa } from './fixtures/fake-yookassa-server';
import { billingHarness, BILLING_YOOKASSA_IP as YOOKASSA_IP } from './fixtures/billing-harness';

const databaseUrl = process.env.DATABASE_URL;

describe.skipIf(!databaseUrl)('payment provider verification and dispatch on real PostgreSQL', () => {
  const h = billingHarness('billing_provider');
  const { wire, account, billing, count, key, paid, fiscal } = h;

  it('AC-5 подделка: чужой IP, цепочка XFF, неоплаченный платёж, сумма перезапроса ≠ заявленной — 400 и ни одной записи', async () => {
    const w = wire();
    const a = await account();
    const { paymentId } = await paid(a, 'nobadge', w);
    const raw = h.yk.notification(paymentId);
    expect((await w.notify(raw, '203.0.113.9')).body.error?.code).toBe('verification_failed');
    expect((await w.notify(raw, `203.0.113.9, ${YOOKASSA_IP}`)).body.error?.code).toBe('no_source_ip');
    h.yk.readAmountOverride = '1.00';
    try { expect((await w.notify(raw)).body.error?.code).toBe('verification_failed'); } finally { h.yk.readAmountOverride = null; }
    // Подделка «оплачено» по НЕоплаченному платежу: перезапрос видит pending.
    const b = await account();
    const r = await w.checkout(b.token, { plan: 'studio', idempotency_key: key() });
    const pending = h.yk.byOrder(r.body.data!.intent_id as string)!;
    const forged = JSON.stringify({ type: 'notification', event: 'payment.succeeded', object: { ...pending, status: 'succeeded', paid: true, captured_at: '2026-09-26T10:00:00.000Z' } });
    expect((await w.notify(forged)).body.error?.code).toBe('verification_failed');
    expect(await count(`SELECT count(*)::int AS n FROM payment_event WHERE provider_event_id IN ($1, $2)`, [`payment_succeeded:${paymentId}`, `payment_succeeded:${pending.id}`])).toBe(0);
    expect((await billing(a.id)).plan).toBe('free');
    expect((await billing(b.id)).plan).toBe('free');
    // Мусор и пустота — 400, не 500.
    expect((await w.notify('not json')).status).toBe(400);
    expect((await w.notify('')).status).toBe(400);
  });

  it('AC-6 недоступность (урок N1): ЮKassa 500 при перезапросе → 503 без единой записи; после восстановления та же доставка применяется полным путём', async () => {
    const w = wire();
    const a = await account();
    const { paymentId } = await paid(a, 'nobadge', w);
    const raw = h.yk.notification(paymentId);
    h.yk.failReads = true;
    try { expect((await w.notify(raw)).status).toBe(503); } finally { h.yk.failReads = false; }
    expect(await count(`SELECT count(*)::int AS n FROM payment_event WHERE provider_event_id = $1`, [`payment_succeeded:${paymentId}`])).toBe(0);
    expect((await w.notify(raw)).body.data).toMatchObject({ applied: true, plan: 'nobadge' });
  });

  it('a store attestation failure leaves no checkout that can block corrected configuration', async () => {
    const remote=await startFakeYooKassa({test:false});
    try {
      const a=await account();
      const adapter=(testMode:boolean)=>createYooKassaProvider({fiscal,shopId:SHOP_ID,secretKey:SECRET,testMode,apiBase:remote.apiBase});
      expect((await wire(adapter(true)).checkout(a.token,{plan:'nobadge',idempotency_key:key()})).status).toBe(503);
      expect(await count('SELECT count(*) AS n FROM payment_intent WHERE account_id=$1',[a.id])).toBe(0);
      expect(remote.posts).toHaveLength(0);
      expect((await wire(adapter(false)).checkout(a.token,{plan:'nobadge',idempotency_key:key()})).status).toBe(201);
      expect(remote.posts).toHaveLength(1);
    } finally {await remote.close();}
  });

  it('one immutable shop attestation admits checkout without a second pre-POST failure', async () => {
    const a=await account(); let probes=0, posts=0;
    const adapter=createYooKassaProvider({fiscal,shopId:SHOP_ID,secretKey:SECRET,testMode:true,
      fetchImpl:async(url,init)=>{
        if(String(url).endsWith('/me')) {probes++;return probes===1?Response.json({account_id:SHOP_ID,test:true}):new Response(null,{status:503});}
        posts++;return fetch(h.yk.apiBase+'/payments',init);
      }});
    const w=wire(adapter);
    expect((await w.checkout(a.token,{plan:'nobadge',idempotency_key:key()})).status).toBe(201);
    expect(probes).toBe(1); expect(posts).toBe(1);
    expect(await count("SELECT count(*) AS n FROM payment_intent WHERE account_id=$1 AND provider_payment_id IS NOT NULL",[a.id])).toBe(1);
  });

  it('a cold retry crossing its dispatch deadline preserves the old intent without POST', async () => {
    const a = await account(), request = { plan: 'nobadge', idempotency_key: key() };
    const first = await wire().checkout(a.token, request);
    const intent = first.body.data!.intent_id;
    await h.pool.query("UPDATE payment_intent SET provider_payment_id=NULL,first_post_at=now()-interval '23 hours 49 minutes 59 seconds' WHERE id=$1", [intent]);
    const before = (await h.pool.query('SELECT checkout_snapshot,first_post_at FROM payment_intent WHERE id=$1', [intent])).rows[0];
    let now = Date.now(), posts = 0, probes = 0, release!: () => void, entered!: () => void;
    const barrier = new Promise<void>(resolve => { release = resolve; });
    const reached = new Promise<void>(resolve => { entered = resolve; });
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now);
    try {
      const cold = createYooKassaProvider({ fiscal, shopId: SHOP_ID, secretKey: SECRET, testMode: true,
        fetchImpl: async (url, init) => {
          if (String(url).endsWith('/me')) { probes++; entered(); await barrier; return Response.json({ account_id: SHOP_ID, test: true }); }
          posts++; return fetch(h.yk.apiBase + '/payments', init);
        } });
      const attempt = wire(cold).checkout(a.token, request);
      await reached; now += 2000; release();
      const refused = await attempt;
      expect([refused.status, refused.body.error?.code, refused.body.error?.intent_id]).toEqual([409, 'payment_reconciliation_required', intent]);
      expect([probes, posts]).toEqual([1, 0]);
      expect(await count('SELECT count(*) AS n FROM payment_intent WHERE account_id=$1', [a.id])).toBe(1);
      const after = (await h.pool.query('SELECT checkout_snapshot,first_post_at,provider_payment_id FROM payment_intent WHERE id=$1', [intent])).rows[0];
      expect(after).toEqual({ ...before, provider_payment_id: null });
    } finally { release(); clock.mockRestore(); }
  });


});

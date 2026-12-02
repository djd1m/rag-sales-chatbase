// Package fulfillment, historical contracts and atomic money accounting on real PostgreSQL.
// Provider verification/dispatch boundary cases share the fixture in billing-provider.integration.test.ts.
import { describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import { expirePaidPlans, readAnswerAllowance, setPlanByOperator } from '../packages/db/src/index';
import { loadCeilings } from '../packages/rag/src/index';
import { createPaymentIntent, applyVerifiedPayment } from '../packages/db/src/payments';
import { createFakePaymentProvider } from '../apps/web/src/server/payments/fake';
import type { PaymentProvider } from '../apps/web/src/server/payments/provider';
import { createWidgetDependencies } from '../apps/web/src/server/widget-deps';
import { createWidgetConfigHandler } from '../apps/web/src/server/widget-handler';
import { billingHarness, BILLING_PUBLIC_ORIGIN as PUBLIC } from './fixtures/billing-harness';
import { environment } from './fixtures/environment';
import { waitForAccountLockWaiters } from './fixtures/postgres-lock-barrier';

const databaseUrl = process.env.DATABASE_URL;
const DAY = 86_400_000;

describe.skipIf(!databaseUrl)('оплата ЮKassa и интерес на настоящем Postgres', () => {
  const h = billingHarness('billing');
  const { wire, account, billing, count, key, paid, fiscal, yookassa, schema } = h;

  it('AC-1 / SC-US-011-1: оплата выключена — оформление 409 payments_off без намерения; «Сообщите мне» пишет pro_interest и событие interest, повтор и 10 одновременных — одна строка', async () => {
    const w = wire(null);
    const a = await account();
    const refused = await w.checkout(a.token, { plan: 'nobadge', idempotency_key: key() });
    expect([refused.status, refused.body.error?.code]).toEqual([409, 'payments_off']);
    expect(await count('SELECT count(*)::int AS n FROM payment_intent WHERE account_id = $1', [a.id])).toBe(0);
    expect((await w.interest(a.token, { plan: 'nobadge', origin_screen: 'upgrade' })).body.data).toEqual({ status: 'recorded' });
    expect((await w.interest(a.token, { plan: 'nobadge', origin_screen: 'upgrade' })).body.data).toEqual({ status: 'already_recorded' });
    const b = await account();
    const burst = await Promise.all(Array.from({ length: 10 }, () => w.interest(b.token, { plan: 'studio', origin_screen: 'pricing' })));
    expect(burst.filter((r) => r.body.data?.status === 'recorded')).toHaveLength(1);
    expect(await count(`SELECT count(*)::int AS n FROM pro_interest WHERE account_id = $1`, [b.id])).toBe(1);
    expect(await count(`SELECT count(*)::int AS n FROM growth_event WHERE account_id = $1 AND type = 'interest'`, [b.id])).toBe(1);
    // Закрытые наборы: неизвестный экран и не-платный план — 422 без записи.
    expect((await w.interest(a.token, { plan: 'studio', origin_screen: 'evil' })).status).toBe(422);
    expect((await w.interest(a.token, { plan: 'free', origin_screen: 'pricing' })).status).toBe(422);
    // Вебхук при выключенной оплате не существует.
    expect((await w.notify('{}')).status).toBe(404);
  });

  it('AC-2: намерение создаётся ДО провайдера; повтор с тем же ключом — то же намерение и ОДИН платёж у ЮKassa; ключ для другого плана — 409', async () => {
    const a = await account();
    let seenBeforeProvider = -1;
    const real = yookassa();
    const spy: PaymentProvider = { ...real, name: real.name, createPayment: async (input) => {
      seenBeforeProvider = await count('SELECT count(*)::int AS n FROM payment_intent WHERE id = $1', [input.orderId]);
      return real.createPayment(input);
    } };
    const w = wire(spy);
    const k = key();
    const before = h.yk.created;
    const first = await w.checkout(a.token, { plan: 'nobadge', idempotency_key: k });
    expect(first.status).toBe(201);
    expect(seenBeforeProvider).toBe(1);
    expect(String(first.body.data!.redirect_url)).toMatch(/^https:\/\/yoomoney\.example\//);
    const second = await w.checkout(a.token, { plan: 'nobadge', idempotency_key: k });
    expect(second.body.data!.intent_id).toBe(first.body.data!.intent_id);
    expect(second.body.data!.redirect_url).toBe(first.body.data!.redirect_url);
    expect(h.yk.created - before).toBe(1);
    expect((await w.checkout(a.token, { plan: 'studio', idempotency_key: k })).body.error?.code).toBe('idempotency_conflict');
    // Строгое равенство плана (ADR-004) и формат ключа — 422 до провайдера.
    for (const plan of ['NOBADGE', ' nobadge', 'free', null]) expect((await w.checkout(a.token, { plan, idempotency_key: key() })).status, String(plan)).toBe(422);
    expect((await w.checkout(a.token, { plan: 'nobadge', idempotency_key: 'short' })).status).toBe(422);
  });

  it('stale offer, current email and fiscal overrides block every provider POST', async () => {
    const a = await account(), w = wire(), before = h.yk.posts.length;
    const request = { plan: 'nobadge', idempotency_key: key() };
    expect((await w.checkout(a.token, { ...request, offer_version: 'old' })).body.error?.code).toBe('offer_version_changed');
    for (const injected of [{ email: 'other@example.invalid' }, { receipt: {} }, { vat_code: 1 }, { amount_minor: 1 }])
      expect((await w.checkout(a.token, { ...request, ...injected })).status).toBe(400);
    await h.pool.query("UPDATE account SET email=$2 WHERE id=$1", [a.id, key().toLowerCase() + '@example.invalid']);
    expect((await w.checkout(a.token, request)).body.error?.code).toBe('email_verification_required');
    expect(h.yk.posts).toHaveLength(before);
    expect(await count('SELECT count(*)::int AS n FROM payment_intent WHERE account_id=$1', [a.id])).toBe(0);
    const email = (await h.pool.query('UPDATE account SET email_verified_at=now() WHERE id=$1 RETURNING email', [a.id])).rows[0].email;
    const opened = await w.checkout(a.token, request);
    expect(opened.status).toBe(201);
    const fixed = h.yk.posts[before]!;
    expect(fixed.body).toMatchObject({
      amount: { value: '1990.00', currency: 'RUB' }, receipt: {
        customer: { email },
        items: [{ quantity: '1.00', amount: { value: '1990.00', currency: 'RUB' }, ...fiscal }]
      }
    });
    // Model a lost POST response after provider acceptance. Only snapshot data may be sent again.
    await h.pool.query('UPDATE payment_intent SET provider_payment_id=NULL WHERE id=$1', [opened.body.data!.intent_id]);
    await w.checkout(a.token, request);
    expect(h.yk.posts[before + 1]).toEqual(fixed);
    await h.pool.query("UPDATE payment_intent SET provider_payment_id=NULL,first_post_at=now()-interval '24 hours' WHERE id=$1", [opened.body.data!.intent_id]);
    expect((await w.checkout(a.token, request)).body.error?.code).toBe('payment_reconciliation_required');
    expect(h.yk.posts).toHaveLength(before + 2);
  });
  it('a trusted webhook before the create response binds the original payment without reopening its form', async () => {
    const a = await account(), real = yookassa(), hooks = wire(real);
    const delayed = wire({
      ...real, createPayment: async input => {
        const payment = await real.createPayment(input);
        h.yk.pay(payment.id);
        expect((await hooks.notify(h.yk.notification(payment.id))).body.data?.applied).toBe(true);
        return payment;
      }
    });
    const opened = await delayed.checkout(a.token, { plan: 'nobadge', idempotency_key: key() });
    expect(opened.body.data).toMatchObject({ status: 'succeeded', redirect_url: null });
    expect(await count('SELECT count(*)::int AS n FROM purchase_mail_delivery WHERE account_id=$1', [a.id])).toBe(1);
  });
  it('AC-3 / SC-US-011-2: уведомление об успехе → план nobadge на 30 дней, намерение succeeded, следующий /w/v1/config — badge_required=false', async () => {
    const w = wire();
    const a = await account();
    const key16 = randomBytes(16).toString('base64url');
    const bot = (await h.pool.query<{ id: string }>(`INSERT INTO bot (account_id, status, public_key, company_name, contact) VALUES ($1, 'active', $2, 'Колос', '+7 900 000-00-00') RETURNING id`,
      [a.id, key16])).rows[0]!.id;
    await h.pool.query(`INSERT INTO allowed_origin (bot_id, origin) VALUES ($1, 'https://shop.example')`, [bot]);
    const config = async () => ((await (await createWidgetConfigHandler(createWidgetDependencies({ pool: h.pool, publicOrigin: PUBLIC, secret: 'x'.repeat(64), allowMutation: async () => true, log: () => {} }))(
      new Request(`${PUBLIC}/w/v1/config?bot=${key16}`, { headers: { origin: 'https://shop.example', 'x-forwarded-for': '198.51.100.23' } }))).json()) as { data: { badge_required: boolean } }).data;
    expect((await config()).badge_required).toBe(true);
    const { intent, paymentId } = await paid(a, 'nobadge', w);
    const r = await w.notify(h.yk.notification(paymentId));
    expect(r.body.data).toMatchObject({ applied: true, plan: 'nobadge' });
    const b = await billing(a.id);
    expect([b.plan, b.plan_source]).toEqual(['nobadge', 'payment']);
    expect(Math.abs(b.plan_paid_until!.getTime() - b.now.getTime() - 30 * DAY)).toBeLessThan(60_000);
    expect((await config()).badge_required).toBe(false);
    expect((await w.status(a.token, intent)).body.data).toMatchObject({ status: 'succeeded', account_plan: 'nobadge' });
    // Чужое намерение — 404, как несуществующее.
    const other = await account();
    expect((await w.status(other.token, intent)).status).toBe(404);
  });

  it('duplicate payment fulfillment grants purchased questions once', async () => {
    const w = wire();
    const a = await account();
    const { paymentId } = await paid(a, 'nobadge', w);
    const raw = h.yk.notification(paymentId);
    expect((await w.notify(raw)).body.data).toMatchObject({ applied: true });
    const once = (await billing(a.id)).plan_paid_until!.getTime();
    expect((await w.notify(raw)).body.data).toEqual({ applied: false, reason: 'duplicate' });
    expect((await billing(a.id)).plan_paid_until!.getTime()).toBe(once);
    const c = await account();
    const second = await paid(c, 'studio', w);
    const burst = await Promise.all(Array.from({ length: 20 }, () => w.notify(h.yk.notification(second.paymentId))));
    expect(burst.every((r) => r.status === 200)).toBe(true);
    expect(burst.filter((r) => r.body.data?.applied === true)).toHaveLength(1);
    expect(await count(`SELECT count(*)::int AS n FROM payment_event WHERE provider_event_id = $1`, [`payment_succeeded:${second.paymentId}`])).toBe(1);
    expect(await count(`SELECT count(*)::int AS n FROM payment WHERE provider_payment_id = $1`, [second.paymentId])).toBe(1);
    expect((await h.pool.query('SELECT granted,used FROM paid_answer_grant WHERE account_id=$1', [c.id])).rows).toEqual([{ granted: 15000, used: 0 }]);
    expect(await count('SELECT count(*) AS n FROM purchase_mail_delivery WHERE account_id=$1', [c.id])).toBe(1);
    const cb = await billing(c.id);
    expect(Math.abs(cb.plan_paid_until!.getTime() - cb.now.getTime() - 30 * DAY)).toBeLessThan(60_000);
  });

  it('AC-7: последовательные разрешённые оплаты прибавляют 60 дней; действующая Студия блокирует младший план', async () => {
    const w = wire(), a = await account();
    for (const plan of ['nobadge', 'studio'] as const) {
      const { paymentId } = await paid(a, plan, w);
      expect((await w.notify(h.yk.notification(paymentId))).body.data?.applied).toBe(true);
    }
    const b = await billing(a.id);
    expect([b.plan, Math.round((b.plan_paid_until!.getTime() - b.now.getTime()) / DAY)]).toEqual(['studio', 60]);
    expect((await w.checkout(a.token, { plan: 'nobadge', idempotency_key: key() })).body.error?.code).toBe('plan_conflict');
    expect((await billing(a.id)).plan_paid_until).toEqual(b.plan_paid_until);
  });

  it('AC-8 сумма ≠ цене намерения: платёж записан needs_review amount_mismatch, план НЕ выдан, намерение не «успех»', async () => {
    const provider = createFakePaymentProvider();
    const w = wire({ ...provider, shop: 'fake:local', fiscal });
    const a = await account();
    const r = await w.checkout(a.token, { plan: 'nobadge', idempotency_key: key() });
    const intent = r.body.data!.intent_id as string;
    const payment = await provider.getPaymentByOrder(intent);
    // Фейк N4 читает сценарий через замыкание на ТОТ ЖЕ объект script — меняется он, а не ссылка.
    (provider.script as { remoteAmountOverrideMinor?: number }).remoteAmountOverrideMinor = 50_000;
    const out = await w.notify(Buffer.from(provider.notificationFor(payment.id, 'payment_succeeded')).toString('utf8'));
    expect(out.body.data).toEqual({ applied: false, reason: 'amount_mismatch' });
    expect((await billing(a.id)).plan).toBe('free');
    const row = (await h.pool.query('SELECT needs_review, review_reason, amount_minor FROM payment WHERE provider_payment_id = $1', [payment.id])).rows[0];
    expect(row).toEqual({ needs_review: true, review_reason: 'amount_mismatch', amount_minor: 50_000 });
    expect((await w.status(a.token, intent)).body.data).toMatchObject({ status: 'reconciliation_required' });
  });

  it('возврат (решение владельца): refund.succeeded — платёж refunded + needs_review, план остаётся до решения оператора', async () => {
    const w = wire();
    const a = await account();
    const { paymentId } = await paid(a, 'nobadge', w);
    await w.notify(h.yk.notification(paymentId));
    const refundId = h.yk.refund(paymentId);
    expect((await w.notify(h.yk.refundNotification(refundId))).body.data).toEqual({ applied: false, reason: 'refund_recorded' });
    expect((await h.pool.query('SELECT status, needs_review, review_reason FROM payment WHERE provider_payment_id = $1', [paymentId])).rows[0])
      .toEqual({ status: 'refunded', needs_review: true, review_reason: 'refund' });
    expect((await billing(a.id)).plan).toBe('nobadge');
  });

  it('отказ у провайдера: платёж отменён → опрос экрана возврата отвечает canceled', async () => {
    const w = wire();
    const a = await account();
    const r = await w.checkout(a.token, { plan: 'nobadge', idempotency_key: key() });
    const intent = r.body.data!.intent_id as string;
    expect((await w.status(a.token, intent)).body.data).toMatchObject({ status: 'pending' });
    h.yk.cancel(h.yk.byOrder(intent)!.id);
    expect((await w.status(a.token, intent)).body.data).toMatchObject({ status: 'canceled' });
  });

  it('ревью, находка 1 (перестановка оплата/возврат): возврат ПРЕЖДЕ оплаты — платёж записан refunded на разбор, оплата после него план не выдаёт', async () => {
    const w = wire();
    const a = await account();
    const { intent, paymentId } = await paid(a, 'nobadge', w);
    const refundId = h.yk.refund(paymentId);
    expect((await w.notify(h.yk.refundNotification(refundId))).body.data).toEqual({ applied: false, reason: 'refund_recorded' });
    expect((await w.notify(h.yk.notification(paymentId))).body.data).toEqual({ applied: false, reason: 'refunded' });
    expect((await billing(a.id)).plan).toBe('free');
    expect((await h.pool.query('SELECT status, needs_review, review_reason, intent_id FROM payment WHERE provider_payment_id = $1', [paymentId])).rows[0])
      .toEqual({ status: 'refunded', needs_review: true, review_reason: 'refund', intent_id: intent });
    // Одновременно: 10 доставок оплаты и 10 возврата одного платежа — в ЛЮБОМ порядке строка платежа одна и она refunded
    // (оплата, успевшая первой, законно выдаёт план — возврат затем разбирает оператор), событий ровно два.
    const b = await account();
    const p2 = await paid(b, 'studio', w);
    const r2 = h.yk.refund(p2.paymentId);
    await Promise.all([...Array.from({ length: 10 }, () => w.notify(h.yk.notification(p2.paymentId))), ...Array.from({ length: 10 }, () => w.notify(h.yk.refundNotification(r2)))]);
    expect((await h.pool.query('SELECT status, needs_review FROM payment WHERE provider_payment_id = $1', [p2.paymentId])).rows).toEqual([{ status: 'refunded', needs_review: true }]);
    expect(await count(`SELECT count(*)::int AS n FROM payment_event WHERE provider_event_id IN ($1, $2)`, [`payment_succeeded:${p2.paymentId}`, `refund_succeeded:${r2}`])).toBe(2);
  });

  it('ревью, находка 2: повтор оформления после суток (ключ у ЮKassa забыт) — тот же платёж, второго нет; отменённый — намерение canceled', async () => {
    const w = wire();
    const a = await account();
    const k = key();
    const before = h.yk.created;
    const first = await w.checkout(a.token, { plan: 'nobadge', idempotency_key: k });
    h.yk.forgetIdempotence();
    const again = await w.checkout(a.token, { plan: 'nobadge', idempotency_key: k });
    expect(again.body.data!.redirect_url).toBe(first.body.data!.redirect_url);
    expect(h.yk.created - before).toBe(1);
    h.yk.cancel(h.yk.byOrder(first.body.data!.intent_id as string)!.id);
    expect((await w.checkout(a.token, { plan: 'nobadge', idempotency_key: k })).body.data).toMatchObject({ status: 'canceled', redirect_url: null });
    expect(h.yk.created - before).toBe(1);
  });

  it('исключение ВНУТРИ транзакции оплаты (урок N1): ключ откатывается, ответ 503, повтор той же доставки применяет полным путём', async () => {
    const w = wire();
    const a = await account();
    const { paymentId } = await paid(a, 'nobadge', w);
    await h.pool.query(`CREATE FUNCTION ${schema}.boom() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'сбой записи'; END $$`);
    await h.pool.query(`CREATE TRIGGER boom BEFORE INSERT ON ${schema}.payment FOR EACH ROW EXECUTE FUNCTION ${schema}.boom()`);
    try { expect((await w.notify(h.yk.notification(paymentId))).status).toBe(503); }
    finally { await h.pool.query(`DROP TRIGGER boom ON ${schema}.payment`); await h.pool.query(`DROP FUNCTION ${schema}.boom()`); }
    expect(await count(`SELECT count(*)::int AS n FROM payment_event WHERE provider_event_id = $1`, [`payment_succeeded:${paymentId}`])).toBe(0);
    expect((await w.notify(h.yk.notification(paymentId))).body.data).toMatchObject({ applied: true, plan: 'nobadge' });
  });

  it('ревью, находка 3: оператор снял план (free) — оплаченный остаток стёрт; новая оплата даёт ровно 30 дней', async () => {
    const w = wire();
    const a = await account();
    const first = await paid(a, 'nobadge', w);
    await w.notify(h.yk.notification(first.paymentId));
    const email = (await h.pool.query<{ email: string }>('SELECT email FROM account WHERE id = $1', [a.id])).rows[0]!.email;
    await setPlanByOperator(h.pool, { email, plan: 'free', operator: 'ops', reason: 'возврат по заявке клиента' });
    expect(await billing(a.id)).toMatchObject({ plan: 'free', plan_source: 'none', plan_paid_until: null });
    const second = await paid(a, 'nobadge', w);
    await w.notify(h.yk.notification(second.paymentId));
    const b = await billing(a.id);
    expect(Math.round((b.plan_paid_until!.getTime() - b.now.getTime()) / DAY)).toBe(30);
  });

  it('active legacy rights block new package checkout', async () => {
    const w = wire();
    const legacy = await account('nobadge');
    const before = h.yk.posts.length;
    expect((await w.checkout(legacy.token, { plan: 'studio', idempotency_key: key() })).body.error?.code).toBe('legacy_entitlement_active');
    expect(await billing(legacy.id)).toMatchObject({ plan: 'nobadge', plan_source: 'none' });
    const legacyStudio = await account('studio');
    expect(['plan_conflict', 'legacy_entitlement_active']).toContain((await w.checkout(legacyStudio.token, { plan: 'nobadge', idempotency_key: key() })).body.error?.code);
    expect(await billing(legacyStudio.id)).toMatchObject({ plan: 'studio', plan_source: 'none' });
    expect(h.yk.posts).toHaveLength(before);
    expect(await count('SELECT count(*) AS n FROM payment_intent WHERE account_id=ANY($1::uuid[])', [[legacy.id, legacyStudio.id]])).toBe(0);
  });

  it('AC-10 оператор: план + журнал + атрибуция converted; без причины, неизвестный план и почта — отказ без изменений', async () => {
    const a = await account();
    const email = (await h.pool.query<{ email: string }>('SELECT email FROM account WHERE id = $1', [a.id])).rows[0]!.email;
    const code = (await h.pool.query<{ id: string }>(`INSERT INTO partner_code (code, "group") VALUES ($1, 'studio') RETURNING id`, [`S${randomBytes(4).toString('hex')}`])).rows[0]!.id;
    await h.pool.query(`INSERT INTO attribution (account_id, partner_code_id, source) VALUES ($1, $2, 'code')`, [a.id, code]);
    expect(await setPlanByOperator(h.pool, { email, plan: 'studio', operator: 'ops', reason: '' })).toEqual({ kind: 'invalid', field: 'reason' });
    expect(await setPlanByOperator(h.pool, { email, plan: 'STUDIO', operator: 'ops', reason: 'пилот' })).toEqual({ kind: 'invalid', field: 'plan' });
    expect(await setPlanByOperator(h.pool, { email: 'nobody@example.ru', plan: 'studio', operator: 'ops', reason: 'пилот' })).toEqual({ kind: 'not_found' });
    expect((await billing(a.id)).plan).toBe('free');
    expect(await setPlanByOperator(h.pool, { email: ` ${email.toUpperCase()} `, plan: 'studio', operator: 'ops', reason: 'пилотная студия' })).toEqual({ kind: 'updated', before: 'free', after: 'studio' });
    expect(await billing(a.id)).toMatchObject({ plan: 'studio', plan_source: 'operator' });
    expect((await h.pool.query(`SELECT status FROM attribution WHERE account_id = $1`, [a.id])).rows[0]!.status).toBe('converted');
    expect((await h.pool.query(`SELECT operator, plan_before, plan_after FROM operator_action WHERE account_id = $1`, [a.id])).rows).toEqual([{ operator: 'ops', plan_before: 'free', plan_after: 'studio' }]);
  });

  it('AC-11 истечение: оплаченный план с прошедшим сроком → free сторожем; план оператора не истекает; оплата поверх плана оператора его не понижает', async () => {
    const w = wire();
    const a = await account();
    const { paymentId } = await paid(a, 'nobadge', w);
    await w.notify(h.yk.notification(paymentId));
    await h.pool.query(`UPDATE account SET plan_paid_until = now() - interval '1 minute' WHERE id = $1`, [a.id]);
    const op = await account();
    const email = (await h.pool.query<{ email: string }>('SELECT email FROM account WHERE id = $1', [op.id])).rows[0]!.email;
    await setPlanByOperator(h.pool, { email, plan: 'studio', operator: 'ops', reason: 'пилотная студия' });
    expect(await expirePaidPlans(h.pool, 100)).toBeGreaterThanOrEqual(1);
    expect(await billing(a.id)).toMatchObject({ plan: 'free', plan_source: 'none' });
    expect(await billing(op.id)).toMatchObject({ plan: 'studio', plan_source: 'operator' });
    expect(['plan_conflict', 'legacy_entitlement_active']).toContain((await w.checkout(op.token, { plan: 'nobadge', idempotency_key: key() })).body.error?.code);
    expect(await billing(op.id)).toMatchObject({ plan: 'studio', plan_source: 'operator' });
  });
  it('legacy payment intent reuse preserves one original row and rejects a different plan', async () => {
    const a = await account(), idempotencyKey = key();
    const input = { accountId: a.id, plan: 'nobadge' as const, priceMinor: 99000, idempotencyKey };
    const first = await createPaymentIntent(h.pool, input);
    expect(first.kind).toBe('created');
    if (first.kind !== 'created') throw new Error('Expected initial intent');
    const repeated = await createPaymentIntent(h.pool, input);
    expect(repeated).toEqual({ kind: 'existing', intent: first.intent });
    expect(await createPaymentIntent(h.pool, { ...input, plan: 'studio', priceMinor: 299000 })).toEqual({ kind: 'conflict' });
    expect(await count('SELECT count(*) AS n FROM payment_intent WHERE account_id=$1', [a.id])).toBe(1);
  });

  it('stale commercial terms refuse new checkout but preserve original retries', async () => {
    const a=await account(), real=yookassa(); let attestations=0, creates=0;
    const w=wire({...real, attestEnvironment:async()=>{attestations++; await real.attestEnvironment?.();},
      createPayment:async input=>{creates++; return real.createPayment(input);}});
    const before=h.yk.posts.length;
    for(const version of [undefined,'legacy-calendar-v1','outdated-purchase-v0']) {
      const result=await w.checkout(a.token,{plan:'nobadge',idempotency_key:key(),purchase_terms_version:version});
      expect([result.status,result.body.error?.code]).toEqual([409,'purchase_terms_changed']);
    }
    expect([attestations,creates]).toEqual([0,0]); expect(h.yk.posts).toHaveLength(before);
    expect(await count('SELECT count(*) AS n FROM payment_intent WHERE account_id=$1',[a.id])).toBe(0);
    const k=key(), opened=await w.checkout(a.token,{plan:'nobadge',idempotency_key:k});
    expect(opened.status).toBe(201);
    const intent=opened.body.data!.intent_id as string;
    // Historical bound fixture: same old fiscal/body/provider binding, predating purchased-credit terms.
    await h.pool.query("UPDATE payment_intent SET price_minor=99000,answer_terms_version='legacy-calendar-v1',answer_questions=NULL,checkout_snapshot=jsonb_set(checkout_snapshot,'{serializedBody}',to_jsonb(replace(checkout_snapshot->>'serializedBody','1990.00','990.00'))) WHERE id=$1",[intent]);
    h.yk.byOrder(intent)!.amount.value='990.00';
    const fixed=(await h.pool.query('SELECT price_minor,answer_terms_version,answer_questions,checkout_snapshot,provider_payment_id,offer_digest FROM payment_intent WHERE id=$1',[intent])).rows[0];
    const repeated=await w.checkout(a.token,{plan:'nobadge',idempotency_key:k,purchase_terms_version:undefined});
    expect(repeated.status).toBe(201); expect(repeated.body.data!.intent_id).toBe(intent);
    expect((await h.pool.query('SELECT price_minor,answer_terms_version,answer_questions,checkout_snapshot,provider_payment_id,offer_digest FROM payment_intent WHERE id=$1',[intent])).rows[0]).toEqual(fixed);
    expect(creates).toBe(1);
    await h.pool.query('UPDATE payment_intent SET provider_payment_id=NULL WHERE id=$1',[intent]);
    expect((await w.checkout(a.token,{plan:'nobadge',idempotency_key:k,purchase_terms_version:'old'})).status).toBe(201);
    expect(h.yk.posts.at(-1)).toEqual({key:intent,body:JSON.parse(fixed.checkout_snapshot.serializedBody)});
    expect((await h.pool.query('SELECT price_minor,answer_terms_version,answer_questions,checkout_snapshot,provider_payment_id,offer_digest FROM payment_intent WHERE id=$1',[intent])).rows[0]).toEqual(fixed);
  });

  it('package slots are checked at checkout and fulfillment without deleting bots', async () => {
    const w=wire();
    const addBots=async(accountId:string,n:number)=>{
      for(let i=0;i<n;i++) await h.pool.query("INSERT INTO bot(account_id,status,public_key,company_name) VALUES($1,'active',$2,'Fixture')",[accountId,randomBytes(16).toString('base64url')]);
    };
    for(const [plan,limit] of [['nobadge',1],['studio',10]] as const) {
      const exact=await account(); await addBots(exact.id,limit);
      const buy=await paid(exact,plan,w); expect((await w.notify(h.yk.notification(buy.paymentId))).body.data?.applied).toBe(true);
      const excess=await account(); await addBots(excess.id,limit+1); const before=h.yk.posts.length;
      const refused=await w.checkout(excess.token,{plan,idempotency_key:key()});
      expect([refused.status,refused.body.error?.code]).toEqual([409,'bot_limit_conflict']);
      expect(h.yk.posts).toHaveLength(before);
      expect(await count('SELECT count(*) AS n FROM payment_intent WHERE account_id=$1',[excess.id])).toBe(0);
      expect(await count("SELECT count(*) AS n FROM bot WHERE account_id=$1 AND status<>'deleted'",[excess.id])).toBe(limit+1);
    }
    const formerStudio=await account(), recipient=await account(); await addBots(formerStudio.id,1); await addBots(recipient.id,1);
    await h.pool.query('UPDATE bot SET studio_account_id=$2 WHERE account_id=$1',[recipient.id,formerStudio.id]);
    expect((await w.checkout(formerStudio.token,{plan:'nobadge',idempotency_key:key()})).body.error?.code).toBe('bot_limit_conflict');
    const late=await account(), opened=await paid(late,'nobadge',w); await addBots(late.id,2);
    expect((await w.notify(h.yk.notification(opened.paymentId))).body.data).toMatchObject({applied:false,reason:'entitlement_conflict'});
    expect(await billing(late.id)).toMatchObject({plan:'free',plan_source:'none',plan_paid_until:null});
    expect(await count('SELECT count(*) AS n FROM paid_answer_grant WHERE account_id=$1',[late.id])).toBe(0);
    expect((await h.pool.query('SELECT needs_review,review_reason FROM payment WHERE provider_payment_id=$1',[opened.paymentId])).rows).toEqual([{needs_review:true,review_reason:'entitlement_conflict'}]);
    expect(await count("SELECT count(*) AS n FROM bot WHERE account_id=$1 AND status<>'deleted'",[late.id])).toBe(2);
  });

  it('late old payment keeps legacy terms or requires entitlement reconciliation', async () => {
    const applyOld=async(accountId:string,priceMinor=99000)=>{
      const opened=await createPaymentIntent(h.pool,{accountId,plan:'nobadge',priceMinor,idempotencyKey:key()});
      if(opened.kind==='conflict') throw Error('legacy fixture');
      const id=randomBytes(16).toString('hex');
      return {intentId:opened.intent.id,apply:()=>applyVerifiedPayment(h.pool,{provider:'yookassa',eventKey:'payment_succeeded:'+id,payloadSha256:'c'.repeat(64),
        payment:{id,orderId:opened.intent.id,amountMinor:priceMinor,feeMinor:0,paidAt:new Date().toISOString()}})};
    };
    const old=await account(), original=await applyOld(old.id);
    expect(await original.apply()).toMatchObject({applied:true,plan:'nobadge'});
    expect(await count('SELECT count(*) AS n FROM paid_answer_grant WHERE account_id=$1',[old.id])).toBe(0);
    expect((await h.pool.query('SELECT answer_entitlement_mode FROM account WHERE id=$1',[old.id])).rows[0].answer_entitlement_mode).toBe('legacy_month');
    const modern=await account(), w=wire(), paidNow=await paid(modern,'nobadge',w);
    expect((await w.notify(h.yk.notification(paidNow.paymentId))).body.data?.applied).toBe(true);
    const prior=(await billing(modern.id)).plan_paid_until, late=await applyOld(modern.id);
    expect(await late.apply()).toMatchObject({applied:false,reason:'entitlement_conflict'});
    expect((await billing(modern.id)).plan_paid_until).toEqual(prior);
    expect((await h.pool.query('SELECT granted,used FROM paid_answer_grant WHERE account_id=$1',[modern.id])).rows).toEqual([{granted:3000,used:0}]);
    expect((await h.pool.query('SELECT needs_review,review_reason,amount_minor FROM payment WHERE intent_id=$1',[late.intentId])).rows).toEqual([{needs_review:true,review_reason:'entitlement_conflict',amount_minor:99000}]);
  });

  it('operator replacement revokes credits and cannot resume them', async () => {
    const a=await account(), w=wire(), first=await paid(a,'nobadge',w);
    await w.notify(h.yk.notification(first.paymentId));
    await h.pool.query('UPDATE paid_answer_grant SET used=123 WHERE account_id=$1',[a.id]);
    const email=(await h.pool.query('SELECT email FROM account WHERE id=$1',[a.id])).rows[0].email;
    await setPlanByOperator(h.pool,{email,plan:'studio',operator:'test-ops',reason:'explicit manual replacement'});
    expect((await h.pool.query('SELECT granted,used,revoked_at FROM paid_answer_grant WHERE account_id=$1',[a.id])).rows).toEqual([{granted:3000,used:123,revoked_at:expect.any(Date)}]);
    expect((await w.checkout(a.token,{plan:'studio',idempotency_key:key()})).body.error?.code).toBe('legacy_entitlement_active');
    await setPlanByOperator(h.pool,{email,plan:'free',operator:'test-ops',reason:'explicit free replacement'});
    const second=await paid(a,'nobadge',w); await w.notify(h.yk.notification(second.paymentId));
    expect((await h.pool.query('SELECT granted,used FROM paid_answer_grant WHERE account_id=$1 AND revoked_at IS NULL',[a.id])).rows).toEqual([{granted:3000,used:0}]);
    expect(Math.round(((await billing(a.id)).plan_paid_until!.getTime()-Date.now())/DAY)).toBe(30);
    expect((await h.pool.query('SELECT used FROM paid_answer_grant WHERE intent_id=$1',[first.intent])).rows[0].used).toBe(123);
  });

  it('operator assignment queued before first-delivery package fulfillment preserves manual rights and reconciles money', async () => {
    const a=await account(), w=wire(), first=await paid(a,'nobadge',w);
    expect((await w.notify(h.yk.notification(first.paymentId))).body.data?.applied).toBe(true);
    await h.pool.query('UPDATE paid_answer_grant SET used=123 WHERE account_id=$1',[a.id]);
    const pending=await paid(a,'nobadge',w), prior=await billing(a.id);
    const email=(await h.pool.query('SELECT email FROM account WHERE id=$1',[a.id])).rows[0].email;
    expect(await count('SELECT count(*) AS n FROM payment WHERE intent_id=$1',[pending.intent])).toBe(0);
    const blocker=await h.pool.connect();
    let operator:ReturnType<typeof setPlanByOperator>|undefined, payment:ReturnType<typeof w.notify>|undefined;
    try {
      await blocker.query('BEGIN');
      await blocker.query('SELECT id FROM account WHERE id=$1 FOR NO KEY UPDATE',[a.id]);
      const pid=Number((await blocker.query('SELECT pg_backend_pid() AS pid')).rows[0].pid);
      operator=setPlanByOperator(h.pool,{email,plan:'nobadge',operator:'test-ops',reason:'manual rights win queued payment'});
      await waitForAccountLockWaiters(h.pool,pid);
      payment=w.notify(h.yk.notification(pending.paymentId));
      await waitForAccountLockWaiters(h.pool,pid,2);
      await blocker.query('COMMIT');
      expect(await operator).toEqual({kind:'updated',before:'nobadge',after:'nobadge'});
      expect(await payment).toMatchObject({status:200,body:{data:{applied:false,reason:'entitlement_conflict'}}});
      expect((await h.pool.query('SELECT plan,plan_source,answer_entitlement_mode,plan_paid_until FROM account WHERE id=$1',[a.id])).rows[0])
        .toEqual({plan:'nobadge',plan_source:'operator',answer_entitlement_mode:'legacy_month',plan_paid_until:prior.plan_paid_until});
      expect(await readAnswerAllowance(h.pool,loadCeilings(environment()),{accountId:a.id}))
        .toMatchObject({kind:'legacy_month',scope:'bot',plan:'nobadge',planSource:'operator',paid:null,monthly:null});
      expect((await h.pool.query('SELECT intent_id,granted,used,revoked_at FROM paid_answer_grant WHERE account_id=$1',[a.id])).rows)
        .toEqual([{intent_id:first.intent,granted:3000,used:123,revoked_at:expect.any(Date)}]);
      expect((await h.pool.query('SELECT status,answer_terms_version FROM payment_intent WHERE id=$1',[pending.intent])).rows[0])
        .toEqual({status:'reconciliation_required',answer_terms_version:'purchase-credits-v1'});
      expect((await h.pool.query('SELECT needs_review,review_reason,amount_minor FROM payment WHERE intent_id=$1',[pending.intent])).rows)
        .toEqual([{needs_review:true,review_reason:'entitlement_conflict',amount_minor:199000}]);
      expect(await count('SELECT count(*) AS n FROM purchase_mail_delivery WHERE intent_id=$1',[pending.intent])).toBe(0);
      expect(await count('SELECT count(*) AS n FROM operator_action WHERE account_id=$1',[a.id])).toBe(1);
    } finally {
      await blocker.query('ROLLBACK'); blocker.release();
      await Promise.all([operator,payment].filter(p=>p!==undefined));
    }
  });

  it('grant insertion failure rolls back payment event access and outbox for an honest retry', async () => {
    const a=await account(), w=wire(), opened=await paid(a,'studio',w);
    await h.pool.query("CREATE FUNCTION reject_paid_grant() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected grant failure'; END $$");
    await h.pool.query('CREATE TRIGGER reject_paid_grant BEFORE INSERT ON paid_answer_grant FOR EACH ROW EXECUTE FUNCTION reject_paid_grant()');
    try { expect((await w.notify(h.yk.notification(opened.paymentId))).status).toBe(503); }
    finally { await h.pool.query('DROP TRIGGER reject_paid_grant ON paid_answer_grant'); await h.pool.query('DROP FUNCTION reject_paid_grant()'); }
    expect(await count('SELECT count(*) AS n FROM payment WHERE provider_payment_id=$1',[opened.paymentId])).toBe(0);
    expect(await count('SELECT count(*) AS n FROM payment_event WHERE provider_event_id=$1',['payment_succeeded:'+opened.paymentId])).toBe(0);
    expect(await count('SELECT count(*) AS n FROM purchase_mail_delivery WHERE account_id=$1',[a.id])).toBe(0);
    expect((await billing(a.id)).plan).toBe('free');
    expect((await w.notify(h.yk.notification(opened.paymentId))).body.data?.applied).toBe(true);
    expect((await h.pool.query('SELECT granted,used FROM paid_answer_grant WHERE account_id=$1',[a.id])).rows).toEqual([{granted:15000,used:0}]);
  });

});

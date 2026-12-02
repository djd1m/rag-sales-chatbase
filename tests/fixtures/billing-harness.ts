// Shared real PostgreSQL + local HTTP payment fixture. Call inside describe;
// each suite gets its own schema, provider server and session map.
import { afterAll, beforeAll, expect } from 'vitest';
import { createHash, randomBytes } from 'node:crypto';
import { createPool, type Pool } from '../../packages/db/src/index';
import { migrate } from '../../packages/db/src/migrate';
import { ANSWER_TERMS_VERSION } from '../../packages/rag/src/constants';
import { readTrustDocument } from '../../apps/web/src/lib/trust-legal-catalog';
import { createBillingDependencies } from '../../apps/web/src/server/billing-deps';
import { createCheckoutHandler, createCheckoutStatusHandler, createInterestHandler, createPaymentWebhookHandler } from '../../apps/web/src/server/billing-handler';
import { createYooKassaProvider } from '../../apps/web/src/server/payments/yookassa';
import type { PaymentProvider } from '../../apps/web/src/server/payments/provider';
import { ensureTestDatabase } from '../../scripts/test-db.mjs';
import { SECRET, SHOP_ID, startFakeYooKassa, type FakeYooKassa } from './fake-yookassa-server';

export const BILLING_PUBLIC_ORIGIN = 'https://sufler.test.invalid';
export const BILLING_YOOKASSA_IP = '185.71.76.10';
const PUBLIC = BILLING_PUBLIC_ORIGIN, YOOKASSA_IP = BILLING_YOOKASSA_IP;
type Json = { data?: Record<string, unknown>; error?: { code: string; message: string; intent_id?: string } };

export function billingHarness(prefix: string) {
  const databaseUrl = process.env.DATABASE_URL;
  let pool: Pool;
  let yk: FakeYooKassa;
  const schema = `${prefix}_${randomBytes(8).toString('hex')}`;
  const sessions = new Map<string, string>();
  beforeAll(async () => {
    if (!databaseUrl || !new URL(databaseUrl).pathname.endsWith('_test')) throw new Error('Интеграционные тесты разрешены только в отдельной БД *_test');
    await ensureTestDatabase(databaseUrl);
    pool = createPool(databaseUrl, schema);
    await pool.query(`CREATE SCHEMA ${schema}`);
    await migrate(pool);
    yk = await startFakeYooKassa();
  }, 60_000);
  afterAll(async () => { await yk?.close(); if (pool) { await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await pool.end(); } });

  const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');
  const fiscal = { payment_mode: 'full_payment' as const, vat_code: 1, payment_subject: 'service' };
  const offerVersion = readTrustDocument('offer').version;
  const yookassa = () => createYooKassaProvider({ fiscal, shopId: SHOP_ID, secretKey: SECRET, testMode: true, apiBase: yk.apiBase });
  function wire(provider: PaymentProvider | null = yookassa()) {
    const deps = createBillingDependencies({
      pool, publicOrigin: PUBLIC, provider, tokenHash, allowMutation: async () => true,
      authenticate: async (token) => (sessions.has(token) ? { account_id: sessions.get(token)! } : null), log: () => {} });
    const call = async (handler: (r: Request) => Promise<Response>, url: string, init: RequestInit) => {
      const r = await handler(new Request(url, init));
      return { status: r.status, body: await r.json() as Json };
    };
    return {
      deps,
      checkout: (token: string, payload: Record<string, unknown>) => call(createCheckoutHandler(deps), `${PUBLIC}/api/checkout`, {
        method: 'POST',
        headers: { origin: PUBLIC, cookie: `__Host-n6_session=${token}`, 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.7' }, body: JSON.stringify({ offer_version: offerVersion, purchase_terms_version: ANSWER_TERMS_VERSION, ...payload })
      }),
      interest: (token: string, payload: unknown) => call(createInterestHandler(deps), `${PUBLIC}/api/interest`, { method: 'POST',
        headers: { origin: PUBLIC, cookie: `__Host-n6_session=${token}`, 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.7' }, body: JSON.stringify(payload) }),
      status: async (token: string, intent: string) => {
        const r = await createCheckoutStatusHandler(deps)(new Request(`${PUBLIC}/api/checkout/${intent}`, { headers: { cookie: `__Host-n6_session=${token}` } }), intent);
        return { status: r.status, body: await r.json() as Json };
      },
      notify: (raw: string, ip = YOOKASSA_IP) => call(createPaymentWebhookHandler(deps), `${PUBLIC}/api/webhooks/yookassa`, { method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': ip }, body: raw }),
    };
  }
  async function account(plan = 'free') {
    const id = (await pool.query<{ id: string }>(`INSERT INTO account (email, password_hash, plan) VALUES ($1, 'x', $2) RETURNING id`,
      [`b${randomBytes(6).toString('hex')}@example.ru`, plan])).rows[0]!.id;
    const token = randomBytes(32).toString('base64url');
    await pool.query('UPDATE account SET email_verified_at=now() WHERE id=$1', [id]);
    await pool.query("INSERT INTO session(account_id,token_hash,expires_at,ip_prefix) VALUES($1,$2,now()+interval '1 day','198.51.100.0/24')", [id, tokenHash(token)]);
    sessions.set(token, id);
    return { id, token };
  }
  const billing = async (id: string) => (await pool.query<{ plan: string; plan_source: string; plan_paid_until: Date | null; now: Date }>(
    'SELECT plan, plan_source, plan_paid_until, now() AS now FROM account WHERE id = $1', [id])).rows[0]!;
  const count = async (sql: string, params: unknown[] = []) => Number((await pool.query<{ n: number }>(sql, params)).rows[0]!.n);
  const key = () => randomBytes(12).toString('base64url');
  // Оформить план и «оплатить» у подменной ЮKassa: id платежа у провайдера и id намерения.
  async function paid(a: { token: string }, plan: 'nobadge' | 'studio', w = wire()) {
    const r = await w.checkout(a.token, { plan, idempotency_key: key() });
    expect(r.status).toBe(201);
    const intent = r.body.data!.intent_id as string;
    const payment = yk.byOrder(intent)!;
    yk.pay(payment.id);
    return { intent, paymentId: payment.id };
  }

  return { get pool() { return pool; }, get yk() { return yk; }, schema,
    wire, account, billing, count, key, paid, fiscal, tokenHash, offerVersion, yookassa };
}

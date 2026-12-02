import { isPaidPlan, readAccountPlan, type AccountPlan, type Ceilings, type PaidPlan } from '@n6/rag';
import type { Pool, PoolClient } from 'pg';
import { ceiling, planTier } from './ceilings.js';
import { isUuid } from './index-jobs.js';

export type AnswerTermsVersion = 'legacy-calendar-v1' | 'purchase-credits-v1';
export interface PurchasedAnswerTerms {
  version: 'purchase-credits-v1';
  questions: number;
  paidDays: 30;
}
// Условия сохранённых намерений остаются прежними при смене публичного каталога.
const PURCHASE_CREDITS_V1_QUESTIONS = { nobadge: 3_000, studio: 15_000 } as const;

export interface PaidCreditBalance {
  granted: number;
  used: number;
  remaining: number;
  expiresAt: string | null;
}

export interface AnswerAllowanceView {
  kind: 'free_month' | 'legacy_month' | 'paid_credits';
  scope: 'bot' | 'account';
  plan: AccountPlan;
  planSource: 'none' | 'payment' | 'operator';
  paid: PaidCreditBalance | null;
  monthly: {
    limit: number;
    used: number;
    remaining: number;
    resetsAt: string;
    entitlementEndsAt: string | null;
  } | null;
}

export class AnswerEntitlementUnavailableError extends Error {
  constructor() {
    super('Аккаунт или бот недоступен для ответа');
    this.name = 'AnswerEntitlementUnavailableError';
  }
}

// Вызывается под блокировкой аккаунта, до обновления срока его доступа.
export async function grantPaidAnswerCreditsTx(tx: PoolClient, input: {
  accountId: string; intentId: string; paymentId: string; purchasedPlan: PaidPlan;
  terms: PurchasedAnswerTerms; now: Date; newPaidUntil: Date;
}): Promise<void> {
  const { accountId, intentId, paymentId, purchasedPlan, terms, now, newPaidUntil } = input;
  if (!isPaidPlan(purchasedPlan) || terms.version !== 'purchase-credits-v1' ||
    terms.questions !== PURCHASE_CREDITS_V1_QUESTIONS[purchasedPlan] || terms.paidDays !== 30 ||
    !Number.isFinite(now.getTime()) || !Number.isFinite(newPaidUntil.getTime()) || newPaidUntil <= now) {
    throw new Error('Непригодные условия выдачи пакета вопросов');
  }
  await tx.query(`UPDATE paid_answer_grant g SET expires_at = $3
    FROM account a WHERE a.id = $1 AND g.account_id = a.id
      AND a.answer_entitlement_mode = 'paid_credits' AND a.plan_source = 'payment' AND a.plan IN ('nobadge', 'studio')
      AND g.expires_at = a.plan_paid_until AND g.expires_at > $2 AND g.available_at <= $2 AND g.revoked_at IS NULL`,
  [accountId, now, newPaidUntil]);
  await tx.query(`INSERT INTO paid_answer_grant
      (account_id, intent_id, payment_id, purchased_plan, terms_version, granted, available_at, expires_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
  [accountId, intentId, paymentId, purchasedPlan, terms.version, terms.questions, now, newPaidUntil]);
}

export async function revokePaidAnswerCreditsTx(tx: PoolClient, accountId: string, now: Date): Promise<void> {
  await tx.query('UPDATE paid_answer_grant SET revoked_at = $2 WHERE account_id = $1 AND revoked_at IS NULL', [accountId, now]);
}

function safeCount(raw: string): number {
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Непригодный баланс вопросов');
  return value;
}

export async function readAnswerAllowance(pool: Pool, ceilings: Ceilings, input: {
  accountId: string; botId?: string;
}): Promise<AnswerAllowanceView | null> {
  const { accountId, botId } = input;
  if (!isUuid(accountId) || (botId !== undefined && !isUuid(botId))) return null;
  const row = (await pool.query<{
    plan: string; plan_source: AnswerAllowanceView['planSource']; plan_paid_until: Date | null; answer_entitlement_mode: string;
    granted: string; used: string; remaining: string; month_used: number; resets_at: Date;
  }>(`SELECT CASE WHEN a.plan_source = 'payment' AND a.plan_paid_until <= statement_timestamp() THEN 'free' ELSE a.plan END AS plan,
      a.plan_source, a.plan_paid_until, a.answer_entitlement_mode, credits.granted, credits.used, credits.remaining,
      COALESCE(q.used, 0) AS month_used,
      (date_trunc('month', statement_timestamp() AT TIME ZONE 'Europe/Moscow') + interval '1 month') AT TIME ZONE 'Europe/Moscow' AS resets_at
    FROM account a
    LEFT JOIN bot b ON b.id = $2 AND b.account_id = a.id AND b.status = 'active'
    LEFT JOIN quota_counter q ON q.scope = 'bot_month_answers' AND q.scope_key = b.id::text
      AND q.period = to_char(statement_timestamp() AT TIME ZONE 'Europe/Moscow', 'YYYY-MM')
    CROSS JOIN LATERAL (
      SELECT COALESCE(SUM(g.granted), 0) AS granted, COALESCE(SUM(g.used), 0) AS used,
        COALESCE(SUM(g.granted - g.used), 0) AS remaining
      FROM paid_answer_grant g WHERE g.account_id = a.id AND a.answer_entitlement_mode = 'paid_credits'
        AND g.expires_at = a.plan_paid_until AND g.expires_at > statement_timestamp()
        AND g.available_at <= statement_timestamp() AND g.revoked_at IS NULL
    ) credits
    WHERE a.id = $1 AND a.status = 'active' AND ($2::uuid IS NULL OR b.id IS NOT NULL)`,
  [accountId, botId ?? null])).rows[0];
  if (!row) return null;

  const plan = readAccountPlan(row.plan);
  const planSource = row.plan_source;
  const entitlementEndsAt = plan !== 'free' && planSource === 'payment' ? row.plan_paid_until?.toISOString() ?? null : null;
  if (plan !== 'free' && row.answer_entitlement_mode === 'paid_credits') return {
    kind: 'paid_credits', scope: 'account', plan, planSource, monthly: null,
    paid: { granted: safeCount(row.granted), used: safeCount(row.used), remaining: safeCount(row.remaining), expiresAt: entitlementEndsAt },
  };
  const kind = plan === 'free' ? 'free_month' : 'legacy_month';
  if (botId === undefined) return { kind, scope: 'bot', plan, planSource, paid: null, monthly: null };
  const limit = ceiling(ceilings, `bot_month_answers:${planTier(plan)}`);
  const used = row.month_used;
  return {
    kind, scope: 'bot', plan, planSource, paid: null,
    monthly: { limit, used, remaining: Math.max(0, limit - used), resetsAt: row.resets_at.toISOString(), entitlementEndsAt },
  };
}

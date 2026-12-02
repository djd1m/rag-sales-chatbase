// Хранилище ядра ответа (AnswerQuestion п.2, п.8; FR-ANSWER-003; FR-LIMIT-001/002) — написано заново
// (ADR-016). Три операции: бот ответа из доверенного идентификатора, квота вопроса по часам БД, журнал вопроса.
import type { Pool } from 'pg';
import { QUESTION_TEXT_TTL_DAYS, readAccountPlan, type AnswerBot, type Ceilings, type ChargeDecision, type PageTopicSource, type QuestionLogEntry } from '@n6/rag';
import { AnswerEntitlementUnavailableError } from './answer-entitlements.js';
import { ownerAnswerCharges, previewAnswerCharges, visitorAnswerCharges } from './ceilings.js';
import { isUuid } from './index-jobs.js';
import { chargeQuota, transaction } from './quota.js';

export interface LoadedAnswerBot extends AnswerBot { plan: ReturnType<typeof readAccountPlan> }
// botId — ТОЛЬКО из серверного разрешения (public_key виджета/токен предпросмотра/сессия кабинета), не из тела.
// Нет строки — null (маршрут отвечает 404, как на чужой ресурс).
export async function loadAnswerBot(pool: Pool, botId: string): Promise<LoadedAnswerBot | null> {
  if (!isUuid(botId)) return null;
  const row = (await pool.query<{ id: string; status: string; company_name: string; contact: string | null; plan: string | null }>(
    `SELECT b.id, b.status, b.company_name, b.contact,
      CASE WHEN a.plan_source = 'payment' AND a.plan_paid_until <= statement_timestamp() THEN 'free' ELSE a.plan END AS plan
      FROM bot b LEFT JOIN account a ON a.id = b.account_id WHERE b.id = $1`, [botId])).rows[0];
  if (!row) return null;
  return { id: row.id, status: row.status, companyName: row.company_name, contact: row.contact, plan: readAccountPlan(row.plan) };
}

export type AnswerQuotaInput =
  | { mode: 'widget'; botId: string; visitorSession: string; ipPrefix: string }
  | { mode: 'preview'; browserSession: string }
  | { mode: 'owner'; botId: string; accountId: string };

export async function chargeAnswerQuota(pool: Pool, ceilings: Ceilings, input: AnswerQuotaInput): Promise<ChargeDecision> {
  if (input.mode === 'preview') return transaction(pool, async (tx) => {
    const now = (await tx.query<{ now: Date }>('SELECT now() AS now')).rows[0]!.now;
    const result = await chargeQuota(tx, previewAnswerCharges(ceilings, { browserSession: input.browserSession, now }));
    return result.granted ? { granted: true } : { granted: false, scope: result.scope };
  });
  if (!isUuid(input.botId) || (input.mode === 'owner' && !isUuid(input.accountId))) throw new AnswerEntitlementUnavailableError();
  for (let attempt = 0; attempt < 3; attempt++) {
    const decision = await transaction<ChargeDecision | 'retry'>(pool, async (tx) => {
      const { botId } = input;
      const candidate = (await tx.query<{ account_id: string | null }>(`SELECT account_id FROM bot WHERE id = $1 AND status = 'active'`,
        [botId])).rows[0]?.account_id;
      if (!candidate || (input.mode === 'owner' && candidate !== input.accountId)) throw new AnswerEntitlementUnavailableError();
      // Тот же порядок, что у передачи и стирания: сначала аккаунт, затем бот.
      const account = (await tx.query<{ status: string }>('SELECT status FROM account WHERE id = $1 FOR NO KEY UPDATE', [candidate])).rows[0];
      const bot = (await tx.query<{ account_id: string | null }>(`SELECT account_id FROM bot WHERE id = $1 AND status = 'active' FOR SHARE`,
        [botId])).rows[0];
      if (!bot?.account_id) throw new AnswerEntitlementUnavailableError();
      if (bot.account_id !== candidate && input.mode === 'widget') return 'retry';
      if (bot.account_id !== candidate || account?.status !== 'active') throw new AnswerEntitlementUnavailableError();

      const entitlement = (await tx.query<{ now: Date; plan: string; answer_entitlement_mode: string }>(
        `WITH decision_time AS MATERIALIZED (SELECT clock_timestamp() AS now)
         SELECT t.now, CASE WHEN a.plan_source = 'payment' AND a.plan_paid_until <= t.now THEN 'free' ELSE a.plan END AS plan,
           a.answer_entitlement_mode FROM account a CROSS JOIN decision_time t WHERE a.id = $1`, [candidate])).rows[0]!;
      const { plan, now } = entitlement;
      const paid = readAccountPlan(plan) !== 'free' && entitlement.answer_entitlement_mode === 'paid_credits';
      const shared = { botId, plan, now, includeMonthly: !paid };
      const charges = input.mode === 'widget'
        ? visitorAnswerCharges(ceilings, { ...shared, visitorSession: input.visitorSession, ipPrefix: input.ipPrefix })
        : ownerAnswerCharges(ceilings, shared);

      await tx.query('SAVEPOINT answer_quota');
      if (paid) {
        const debited = await tx.query(`UPDATE paid_answer_grant SET used = used + 1 WHERE id = (
            SELECT g.id FROM paid_answer_grant g JOIN account a ON a.id = g.account_id
            WHERE g.account_id = $1 AND g.expires_at = a.plan_paid_until AND g.expires_at > $2 AND g.available_at <= $2
              AND g.revoked_at IS NULL AND g.used < g.granted
            ORDER BY g.created_at, g.id LIMIT 1
          ) AND used < granted RETURNING id`, [candidate, now]);
        if (!debited.rowCount) {
          await tx.query('RELEASE SAVEPOINT answer_quota');
          return { granted: false, scope: 'paid_answer_credits' };
        }
      }
      const result = await chargeQuota(tx, charges);
      if (!result.granted) await tx.query('ROLLBACK TO SAVEPOINT answer_quota');
      await tx.query('RELEASE SAVEPOINT answer_quota');
      return result.granted ? { granted: true } : { granted: false, scope: result.scope };
    });
    if (decision !== 'retry') return decision;
  }
  throw new AnswerEntitlementUnavailableError();
}

// Заголовки страниц бота для примеров тем в шаблоне светской беседы (small-talk, A-N6-074). Только ЭТОТ бот
// (bot_id в том же SQL), только прочитанные страницы (без skipped_reason), в порядке обхода: первые страницы сайта —
// главная и её разделы. 30 строк хватает на 3 темы после отбрасывания пустых, общих и повторов (topicsFromTitles).
// A-N6-076: у каждой страницы ещё и context_path первого по порядку фрагмента, чей путь не равен заголовку страницы
// (фрагмент внутри раздела); первый раздел из него выделяет pageHeading в @n6/rag — он подменяет негодный заголовок
// страницы (адрес `<title>http://info.cern.ch</title>`, пустой). Страница без заголовка И без раздела отсеивается ДО
// LIMIT, чтобы пустые страницы не съедали 30 строк.
export const PAGE_TITLES_LIMIT = 30;
export async function readBotPageTitles(pool: Pool, botId: string): Promise<PageTopicSource[]> {
  if (!isUuid(botId)) return [];
  const rows = (await pool.query<{ title: string; path: string | null }>(`SELECT p.title, h.path FROM page p
    LEFT JOIN LATERAL (SELECT c.context_path AS path FROM chunk c WHERE c.page_id = p.id AND c.bot_id = $1
      AND c.context_path <> '' AND c.context_path <> p.title ORDER BY c.ordinal LIMIT 1) h ON true
    WHERE p.bot_id = $1 AND p.skipped_reason IS NULL AND (p.title <> '' OR h.path IS NOT NULL)
    ORDER BY p.created_at, p.id LIMIT $2`, [botId, PAGE_TITLES_LIMIT])).rows;
  return rows.map((row) => ({ title: row.title, path: row.path }));
}

// Журнал вопроса: текст — только у unknown и со сроком 14 дней (152-ФЗ; CHECK question_text_only_unknown —
// вторая линия). У answered — только id процитированных фрагментов.
// refused_origin (отказ CheckOrigin) и not_verified (ворота A-N6-035, gate-onboarding) пишет маршрут виджета — всегда без текста.
export async function recordQuestion(pool: Pool, entry: Omit<QuestionLogEntry, 'outcome'> & { outcome: QuestionLogEntry['outcome'] | 'refused_origin' | 'not_verified'; visitorSessionId: string | null }): Promise<void> {
  if (entry.text !== null && entry.outcome !== 'unknown') throw new Error('Текст вопроса хранится только у исхода unknown (152-ФЗ)');
  await pool.query(`INSERT INTO question_log (bot_id, visitor_session_id, outcome, text, text_expires_at, cited_chunk_ids)
    VALUES ($1, $2, $3, $4, CASE WHEN $4::text IS NULL THEN NULL ELSE now() + make_interval(days => $5) END, $6::uuid[])`,
  [entry.botId, entry.visitorSessionId, entry.outcome, entry.text, QUESTION_TEXT_TTL_DAYS, entry.citedChunkIds]);
}

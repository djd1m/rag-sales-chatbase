import type { AnswerAllowanceView } from '@n6/db';

const count = (value: number) => value.toLocaleString('ru-RU');
const date = (value: string) => new Date(value).toLocaleString('ru-RU', {
  timeZone: 'Europe/Moscow', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit',
});

/** Server-authoritative allowance. A failed read is visibly unavailable, never a zero balance. */
export function AnswerAllowancePanel({ allowance }: { allowance: AnswerAllowanceView | null }) {
  if (!allowance) return <section className="card stack cabinet-notice" aria-label="Вопросы по плану">
    <h2>Вопросы по плану</h2><p role="status">Баланс вопросов временно недоступен. Обновите страницу позже.</p>
  </section>;
  if (allowance.kind === 'paid_credits') {
    const paid = allowance.paid;
    if (!paid) return <AnswerAllowancePanel allowance={null} />;
    return <section className="card stack cabinet-notice" aria-label="Пакет вопросов">
      <h2>Пакет вопросов</h2>
      <p>Осталось <strong>{count(paid.remaining)}</strong> из {count(paid.granted)} вопросов. Использовано: {count(paid.used)}.</p>
      <p>Общий баланс аккаунта для всех ваших ботов. Вопросы посетителей и тестовые вопросы в кабинете расходуют один пакет.</p>
      {paid.expiresAt && <p>Доступ и вопросы действуют до <time dateTime={paid.expiresAt}>{date(paid.expiresAt)} МСК</time>.</p>}
      {paid.remaining === 0 && <p role="alert" className="notice danger-notice">Вопросы пакета закончились. Чтобы продолжить, купите новый пакет. Баланс не обновляется завтра или в начале месяца.</p>}
      <p>При продлении до окончания доступа остаток сохраняется, вопросы покупки прибавляются, а срок увеличивается на 30 дней. После окончания доступа старый остаток сгорает и не восстанавливается.</p>
      <p><a className="button secondary" href={`/upgrade?plan=${allowance.plan === 'studio' ? 'studio' : 'nobadge'}`}>Купить или продлить пакет</a></p>
    </section>;
  }
  const monthly = allowance.monthly;
  const legacy = allowance.kind === 'legacy_month';
  return <section className="card stack cabinet-notice" aria-label="Вопросы по плану">
    <h2>{legacy ? 'Прежний месячный план' : 'Бесплатные вопросы'}</h2>
    {legacy && <p>{allowance.planSource === 'operator' ? 'План назначен вручную.' : 'Сохраняются условия прежнего плана.'} Действует отдельный месячный предел на каждого бота. Новый пакет можно купить после окончания этих прав или обратиться в <a href="/support">поддержку</a>.</p>}
    {monthly ? <>
      <p>Осталось <strong>{count(monthly.remaining)}</strong> из {count(monthly.limit)} вопросов на этого бота. Использовано: {count(monthly.used)}.</p>
      {monthly.remaining === 0 && <p role="alert" className="notice danger-notice">Месячный лимит ответов исчерпан. Посетители видят отказ с вашим контактом.</p>}
      <p>Месячный предел обновляется <time dateTime={monthly.resetsAt}>{date(monthly.resetsAt)} МСК</time>. Тестовые вопросы в кабинете расходуют тот же предел.</p>
      {monthly.entitlementEndsAt && <p>Текущие платные права действуют до <time dateTime={monthly.entitlementEndsAt}>{date(monthly.entitlementEndsAt)} МСК</time>.</p>}
    </> : <p>Вопросы считаются отдельно для каждого бота по календарным месяцам Москвы. Остаток доступен на странице бота.</p>}
  </section>;
}

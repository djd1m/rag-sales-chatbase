import { BOTS_BY_PLAN, PAGES_BY_PLAN, PDFS_BY_PLAN, PLAN_PRICE_MINOR, PAID_ANSWER_QUESTIONS, formatRubles } from '@n6/rag';
import type { Theme } from '../../lib/theme';
import { SiteHeader } from '../SiteHeader';

export interface PlanAnswers { free: { day: number; month: number }; paid: { day: number } }
const count = (n: number) => n.toLocaleString('ru-RU');
export function plansFor(answers: PlanAnswers) {
  return [
    { id: 'free', name: 'Попробовать', description: 'Проверьте ответы по своим материалам. В окне чата будет подпись «Работает на Суфлёре».', price: formatRubles(0), period: '', bots: BOTS_BY_PLAN.free, pages: PAGES_BY_PLAN.free, pdf: PDFS_BY_PLAN.free,
      day: answers.free.day, questions: answers.free.month, badge: 'Обязательна' },
    { id: 'nobadge', name: 'Для своего сайта', description: 'Отвечайте клиентам без подписи Суфлёра в окне чата.', price: formatRubles(PLAN_PRICE_MINOR.nobadge), period: ' / 30 дней', bots: BOTS_BY_PLAN.nobadge,
      pages: PAGES_BY_PLAN.nobadge, pdf: PDFS_BY_PLAN.nobadge, day: answers.paid.day, questions: PAID_ANSWER_QUESTIONS.nobadge, badge: 'нет' },
    { id: 'studio', name: 'Для студии', description: 'Общий пакет вопросов для ваших ботов. После передачи клиенту бот использует план нового владельца.', price: formatRubles(PLAN_PRICE_MINOR.studio), period: ' / 30 дней', bots: BOTS_BY_PLAN.studio,
      pages: PAGES_BY_PLAN.studio, pdf: PDFS_BY_PLAN.studio, day: answers.paid.day, questions: PAID_ANSWER_QUESTIONS.studio, badge: 'у ботов клиентов на бесплатном плане' },
  ] as const;
}
export type PricingPlan = ReturnType<typeof plansFor>[number];

export function Pricing({ theme, answers }: { theme: Theme; answers: PlanAnswers }) {
  const plans = plansFor(answers);
  return <><SiteHeader theme={theme} />
    <main className="center container stack">
      <header className="stack"><p className="eyebrow">Тарифы</p><h1>Выберите план для своей задачи</h1>
        <p className="intro">Платные пакеты дают вопросы сразу и доступ на 30 дней. Оплата разовая, без автопродления.</p></header>
      <div className="plans">
        {plans.map(plan => <article key={plan.id} className={`card plan${plan.id === 'nobadge' ? ' featured' : ''}`} aria-labelledby={`plan-${plan.id}`}>
          <h2 id={`plan-${plan.id}`}>{plan.name}</h2>
          <p>{plan.description}</p>
          <p className="price">{plan.price}<small>{plan.period}</small></p>
          {plan.id === 'nobadge' && <p className="badge-row"><span>«Работает на Суфлёре»</span><strong className="accent-text">— убрать</strong></p>}
          <ul>
            <li>Ботов: {count(plan.bots)}</li>
            <li>Страниц за чтение сайта: {count(plan.pages)}</li>
            <li>PDF на бота: {count(plan.pdf)}</li>
            <li>Ответов в сутки на бота: {count(plan.day)}</li>
            <li>{plan.id === 'free' ? 'Вопросов в календарный месяц на бота' : 'Вопросов в пакете на аккаунт'}: {count(plan.questions)}</li>
            {plan.id === 'studio' && <li>Общий баланс для всех ваших ботов</li>}
          </ul>
          <a className={`button${plan.id === 'nobadge' ? '' : ' secondary'}`} href={plan.id === 'free' ? '/#site-url' : `/upgrade?plan=${plan.id}`}>
            {plan.id === 'free' ? 'Создать бота' : plan.id === 'nobadge' ? 'Убрать бейдж' : 'Подключить студию'}</a>
        </article>)}
      </div>
      <section className="stack" aria-labelledby="compare-title"><h2 id="compare-title">Сравнение</h2>
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Таблица сравнения планов">
          <table><thead><tr><th scope="col">Предел</th>{plans.map(p => <th key={p.id} scope="col">{p.name}</th>)}</tr></thead>
            <tbody>
              <tr><th scope="row">Цена за 30 дней</th>{plans.map(p => <td key={p.id}>{p.price}</td>)}</tr>
              <tr><th scope="row">Ботов</th>{plans.map(p => <td key={p.id}>{count(p.bots)}</td>)}</tr>
              <tr><th scope="row">Страниц за чтение сайта</th>{plans.map(p => <td key={p.id}>{count(p.pages)}</td>)}</tr>
              <tr><th scope="row">PDF на бота</th>{plans.map(p => <td key={p.id}>{count(p.pdf)}</td>)}</tr>
              <tr><th scope="row">Ответов в сутки на бота</th>{plans.map(p => <td key={p.id}>{count(p.day)}</td>)}</tr>
              <tr><th scope="row">Вопросов</th>{plans.map(p => <td key={p.id}>{count(p.questions)}{p.id === 'free' ? ' в календарный месяц на бота' : ' в пакете на аккаунт'}</td>)}</tr>
              <tr><th scope="row">Подпись «Работает на Суфлёре»</th>{plans.map(p => <td key={p.id}>{p.badge}</td>)}</tr>
            </tbody></table>
        </div>
      </section>
      <section className="faq" aria-labelledby="faq-title"><h2 id="faq-title">Вопросы</h2>
        <details><summary>Как считаются периоды и страницы?</summary><p>Бесплатные вопросы обновляются по календарным месяцам Москвы. Платный пакет общий для ботов аккаунта и не обновляется при смене месяца. Суточные пределы на бота сохраняются. Страницы ограничены за одно чтение источника сайта. Доступ по платному пакету действует 30 дней.</p></details>
        <details open><summary>Что считается ответом?</summary><p>Вопросы посетителей и тестовые вопросы владельца в кабинете расходуют один баланс, включая честное «не знаю» с вашим контактом. Вопросы, отклонённые из-за исчерпанного предела или с чужого сайта, не считаются. Вопросы в предпросмотре считаются отдельно и в предел плана не входят.</p></details>
        <details><summary>Что будет, когда ответы закончатся?</summary><p>Посетитель увидит ваш контакт вместо ответа, а вы — предупреждение в кабинете. Для продолжения купите новый пакет: платные вопросы не восстанавливаются завтра или в начале месяца.</p></details>
        <details><summary>Можно убрать подпись без оплаты?</summary><p>Нет: подпись на бесплатном плане — условие использования. Её показ решает сервер, а не настройка на сайте.</p></details>
        <details><summary>Что будет через 30 дней?</summary><p>План вернётся на бесплатный, и подпись снова появится на сайте. При продлении до окончания доступа неиспользованные вопросы сохраняются, вопросы нового пакета прибавляются, а срок увеличивается на 30 дней. После окончания доступа старый остаток сгорает и новой покупкой не восстанавливается.</p></details>
      </section>
    </main></>;
}

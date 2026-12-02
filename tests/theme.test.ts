// из N5: projects/05-podcast-clips-opus/tests/theme.test.ts (коммит 90fe80a) — адаптировано: cookie n6_theme, токены N6,
// без SSR-страниц /c/ и /g/ (у N6 их нет); добавлены страж «палитра не N5» и разметка каркаса design-shell.
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { THEME_COLOR, themeCookie, themeFromCookie } from '../apps/web/src/lib/theme';
import { ThemeToggle } from '../apps/web/src/app/ThemeToggle';
import { Landing } from '../apps/web/src/app/Landing';
import type { AnswerAllowanceView } from '@n6/db';
import { AnswerAllowancePanel } from '../apps/web/src/app/dashboard/AnswerAllowancePanel';
import { Pricing, plansFor } from '../apps/web/src/app/pricing/Pricing';
import { AuthForm } from '../apps/web/src/app/login/AuthForm';
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }) }));

it('login advertises recovery only when email delivery is configured', () => {
  for (const recoveryAvailable of [undefined, false, true]) {
    const html = renderToStaticMarkup(createElement(AuthForm, { recoveryAvailable }));
    expect(html.includes('href="/forgot"')).toBe(recoveryAvailable === true);
    expect(html).toContain('Войти');
  }
  expect(renderToStaticMarkup(createElement(AuthForm, { recoveryAvailable: true, initialMode: 'register' }))).not.toContain('href="/forgot"');
});

describe('themeFromCookie — тёмная, кроме ровно одной пары n6_theme=light (fail-closed)', () => {
  it('явный выбор светлой', () => {
    expect(themeFromCookie('n6_theme=light')).toBe('light');
    expect(themeFromCookie('a=1; n6_theme=light; b=2')).toBe('light');
    expect(themeFromCookie('a=1;n6_theme=light')).toBe('light');
  });
  it.each([
    undefined, '', 'n6_theme=dark', 'n6_theme=LIGHT', 'n6_theme= light', 'n6_theme=light ', 'n6_theme =light',
    'n6_theme=light; n6_theme=dark', 'n6_theme=light; n6_theme=light', 'n6_theme=', 'n6_theme', 'x_n6_theme=light',
    'n6_themes=light', 'n6_theme="light"', 'n6_theme=l%69ght', 'garbage;;;==', 'n6_theme=💡', 'n5_theme=light',
  ])('%j → dark', header => { expect(themeFromCookie(header)).toBe('dark'); });
  it('нестроковый вход от вызывающего — тоже тёмная', () => {
    expect(themeFromCookie(42 as unknown as string)).toBe('dark');
  });
  it('пишет только закрытое множество с согласованными атрибутами', () => {
    expect(themeCookie('light')).toBe('n6_theme=light; Path=/; Max-Age=31536000; SameSite=Lax; Secure');
    expect(themeCookie('dark')).toBe('n6_theme=dark; Path=/; Max-Age=31536000; SameSite=Lax; Secure');
    expect(themeCookie('LIGHT' as 'light')).toContain('n6_theme=dark;');
    expect(themeCookie('light')).not.toContain('HttpOnly');
  });
});

type Tokens = Record<string, string>;
function block(css: string, selector: RegExp, where: string): Tokens {
  const match = selector.exec(css);
  if (!match) throw new Error(`token block not found in ${where}`);
  const tokens: Tokens = {};
  for (const [, name, value] of match[1]!.matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/g)) tokens[name!] = value!.trim();
  if (Object.keys(tokens).length < 5) throw new Error(`token block too small in ${where}`);
  return tokens;
}
const DARK = /:root\s*\{([^}]*)\}/, LIGHT = /:root\[data-theme=light\]\s*\{([^}]*)\}/;
const globals = readFileSync('apps/web/src/app/globals.css', 'utf8');
const COLOR = /#[0-9a-fA-F]{3,8}\b|\bwhite\b|\bblack\b|rgba?\(|%23/;
const NON_COLOUR = /^space-|^radius-|^control-h$|^nav-h$/;

describe('цветовые токены — один источник значений', () => {
  const dark = block(globals, DARK, 'globals dark'), light = block(globals, LIGHT, 'globals light');
  it('обе темы определяют одни и те же цветовые токены, и значения различаются', () => {
    const colour = (t: Tokens) => Object.keys(t).filter(k => !NON_COLOUR.test(k)).sort();
    expect(colour(light)).toEqual(colour(dark));
    for (const key of ['paper', 'surface', 'surface-2', 'ink', 'muted', 'line', 'field-line', 'accent', 'btn-bg', 'btn-fg', 'focus', 'danger', 'select-arrow'])
      expect(dark[key], key).not.toBe(light[key]);
    expect(globals).toMatch(/:root\s*\{\s*color-scheme:dark;/);
    expect(globals).toMatch(/:root\[data-theme=light\]\s*\{\s*color-scheme:light;/);
    expect(globals).not.toContain('prefers-color-scheme');
  });
  it('вне двух блоков токенов цветовых литералов нет', () => {
    const rest = globals.replace(DARK, '').replace(LIGHT, '');
    expect(rest.split('\n').filter(line => COLOR.test(line))).toEqual([]);
  });
  it('цвет адресной строки = --paper каждой темы', () => {
    expect(THEME_COLOR).toEqual({ dark: dark.paper, light: light.paper });
  });
  // Палитра «Суфлёра» своя (задание владельца): ни одно значение цветового токена не совпадает с N5 «КлипМейкер».
  it('палитра не повторяет N5', () => {
    const n5 = readFileSync('tests/fixtures/n5-palette.txt', 'utf8').match(/#[0-9a-f]{6}/gi)!.map(v => v.toLowerCase());
    expect(n5.length).toBeGreaterThan(20);
    const ours = [...Object.values(dark), ...Object.values(light)].flatMap(v => v.match(/#[0-9a-f]{6}/gi) ?? []).map(v => v.toLowerCase());
    expect(ours.filter(v => n5.includes(v) && !['#ffffff', '#000000'].includes(v))).toEqual([]);
  });
});

describe('каркас design-shell — разметка', () => {
  const landing = renderToStaticMarkup(createElement(Landing, { theme: 'dark' }));
  it('лендинг: ОДНО поле и ОДИН основной призыв в герое (FR-LOOK-001, 007)', () => {
    const hero = landing.slice(landing.indexOf('<section class="hero'), landing.indexOf('</section>'));
    expect(hero.match(/<input/g)).toHaveLength(1);
    expect(hero.match(/<button/g)).toHaveLength(1);
    expect(hero).toContain('id="site-url"');
    expect(hero).toContain('<label for="site-url">Адрес вашего сайта</label>');
    expect(hero).toContain('>Создать бота</button>');
    // Поле адреса без type=url: иначе браузер отвергнет «stomatologia.ru» без схемы.
    expect(hero).toContain('type="text"'); expect(hero).toContain('inputMode="url"');
  });
  it('лендинг: порядок секций FR-LOOK-012 и тарифы в одно действие (FR-LOOK-002)', () => {
    const order = ['hero-title', 'example-title', 'how-title', 'who-title', 'trust-title', 'plans-title', 'faq-title'].map(id => landing.indexOf(`id="${id}"`));
    expect(order.every(i => i > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(landing).toContain('href="/pricing"');
    expect(landing).toContain('Суфлёр');
  });
  it('тарифы: три плана канона, видимая строка снятия бейджа у «Без бейджа», FAQ «что считается ответом» (FR-TARIFF-002)', () => {
    const answers = { free: { day: 50, month: 300 }, paid: { day: 300 } };
    const html = renderToStaticMarkup(createElement(Pricing, { theme: 'light', answers }));
    const plans = plansFor(answers);
    expect(plans.map(p => p.name)).toEqual(['Попробовать', 'Для своего сайта', 'Для студии']);
    expect(html).not.toContain('Чаще выбирают');
    expect(plans.map(p => p.id)).toEqual(['free', 'nobadge', 'studio']);
    // Цены — из PLAN_PRICE_MINOR (копейки), разряды и знак рубля — через неразрывный пробел.
    expect(plans.map(p => p.price)).toEqual(['0\u00a0₽', '1\u00a0990\u00a0₽', '9\u00a0990\u00a0₽']);
    // Approved package prices are the current commercial terms.
    expect(html).not.toContain('Цена предварительная');
    expect(html).toContain('href="/upgrade?plan=nobadge"');
    expect(html).toContain('href="/upgrade?plan=studio"');
    const nobadge = html.slice(html.indexOf('id="plan-nobadge"'), html.indexOf('id="plan-studio"'));
    expect(nobadge).toContain('class="badge-row"');
    expect(nobadge).toContain('Работает на Суфлёре');
    expect(html.match(/class="badge-row"/g)).toHaveLength(1);
    expect(plans.map(p => p.questions)).toEqual([300, 3000, 15000]);
    expect(html).toContain('старый остаток сгорает');
    expect(html).not.toContain('Ответов в месяц на бота');
    expect(html).toContain('Что считается ответом?');
    expect(html).toContain('class="table-wrap"');
  });
});

it('переключатель: класс ≥ 44 px, одно доступное имя, состояние в aria-pressed, type=button', () => {
  const dark = renderToStaticMarkup(createElement(ThemeToggle, { initial: 'dark' }));
  const light = renderToStaticMarkup(createElement(ThemeToggle, { initial: 'light' }));
  for (const html of [dark, light]) {
    expect(html).toContain('type="button"'); expect(html).toContain('class="theme-toggle secondary"');
    expect(html).toContain('aria-label="Светлая тема"');
  }
  expect(dark).toContain('aria-pressed="false"'); expect(light).toContain('aria-pressed="true"');
  expect(globals).toMatch(/\.theme-toggle \{[^}]*min-width:2\.75rem;[^}]*min-height:2\.75rem;/);
});


it('allowance UI preserves shared paid balance, exhaustion, unavailable reads and monthly policy', () => {
  const render = (allowance: AnswerAllowanceView | null) => renderToStaticMarkup(createElement(AnswerAllowancePanel, { allowance }));
  const paid: AnswerAllowanceView = { kind: 'paid_credits', scope: 'account', plan: 'studio', planSource: 'payment', monthly: null,
    paid: { granted: 18000, used: 4000, remaining: 14000, expiresAt: '2027-01-31T21:00:00Z' } };
  const balance = render(paid);
  expect(balance).toContain('14 000'); expect(balance).toContain('18 000'); expect(balance).toContain('4 000');
  expect(balance).toContain('Общий баланс аккаунта'); expect(balance).toContain('2027-01-31T21:00:00Z');
  expect(balance).toContain('/upgrade?plan=studio'); expect(balance).not.toContain('Месячный лимит');
  const exhausted = render({ ...paid, paid: { ...paid.paid!, used: 18000, remaining: 0 } });
  expect(exhausted).toContain('Вопросы пакета закончились'); expect(exhausted).toContain('не обновляется завтра или в начале месяца');
  const unavailable = render(null);
  expect(unavailable).toContain('временно недоступен'); expect(unavailable).not.toContain('Осталось');
  expect(unavailable).not.toContain('закончились');
  const accountMonthly = render({ kind: 'free_month', scope: 'bot', plan: 'free', planSource: 'none', monthly: null, paid: null });
  expect(accountMonthly).toContain('Остаток доступен на странице бота'); expect(accountMonthly).not.toContain('Осталось');
  const legacy = render({ kind: 'legacy_month', scope: 'bot', plan: 'nobadge', planSource: 'operator', paid: null,
    monthly: { limit: 3000, used: 3000, remaining: 0, resetsAt: '2027-01-31T21:00:00Z', entitlementEndsAt: null } });
  expect(legacy).toContain('План назначен вручную'); expect(legacy).toContain('Месячный лимит ответов исчерпан');
  expect(legacy).toContain('/support'); expect(legacy).toContain('2027-01-31T21:00:00Z');
});

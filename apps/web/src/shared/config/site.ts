/**
 * Публичные настройки сайта. Значения приходят из окружения, чтобы один и тот же
 * образ работал на разных доменах (см. `.env.example`).
 *
 * Внимание: переменные с префиксом NEXT_PUBLIC_ встраиваются в бандл на этапе сборки,
 * поэтому для Docker-образа они передаются build-args. Секретов здесь быть не может.
 */
function requiredOrFallback(value: string | undefined, fallback: string): string {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : fallback;
}

/** Необязательное значение: пустая строка в окружении означает «не задано». */
function optional(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Тема оформления. `razmetka` — направление A (кобальт, Unbounded), `kaskad` — C «Тёмный премиум»
 * (беж/шоколад, Literata). Выбор — через `NEXT_PUBLIC_SITE_THEME`; одна сборка обслуживает бренд
 * целиком, значения токенов живут в `globals.css`.
 */
export type SiteTheme = 'razmetka' | 'kaskad';

const THEMES: readonly SiteTheme[] = ['razmetka', 'kaskad'];

function readTheme(value: string | undefined): SiteTheme {
  const trimmed = value?.trim();
  return THEMES.includes(trimmed as SiteTheme) ? (trimmed as SiteTheme) : 'razmetka';
}

export const siteConfig = {
  name: requiredOrFallback(process.env.NEXT_PUBLIC_SITE_NAME, 'Стриж Lab'),
  shortName: requiredOrFallback(process.env.NEXT_PUBLIC_SITE_SHORT_NAME, 'Стриж'),
  theme: readTheme(process.env.NEXT_PUBLIC_SITE_THEME),
  description: requiredOrFallback(
    process.env.NEXT_PUBLIC_SITE_DESCRIPTION,
    'Салон красоты в Москве: услуги, мастера и онлайн-запись.',
  ),
  /** Канонический адрес: используется в metadataBase и ссылках. */
  url: requiredOrFallback(process.env.NEXT_PUBLIC_SITE_URL, 'https://strizhlab.ru'),
  city: requiredOrFallback(process.env.NEXT_PUBLIC_SITE_CITY, 'Москва'),
  locale: 'ru-RU',
  timeZone: requiredOrFallback(process.env.NEXT_PUBLIC_SITE_TIMEZONE, 'Europe/Moscow'),
  apiUrl: requiredOrFallback(process.env.NEXT_PUBLIC_API_URL, 'http://localhost:3001'),
  /** Телефон салона для публичных страниц. Не задан — ссылку не показываем. */
  phone: optional(process.env.NEXT_PUBLIC_SITE_PHONE),
  /** Адрес салона для публичных страниц. Не задан — блок не показываем. */
  address: optional(process.env.NEXT_PUBLIC_SITE_ADDRESS),
} as const;

export type SiteConfig = typeof siteConfig;

/**
 * Кадры для героя и галереи «Наши работы» (тема «Каскад», ТЗ-1).
 *
 * Изображения сгенерированы ИИ (см. `scripts/gen-kaskad-photos.mjs`) и лежат в
 * `apps/web/public/works/`. Это визуализация темы, а не фото реальных клиентов салона:
 * подпись об этом стоит под галереей, и её нельзя убирать.
 *
 * Список статический (не из API): кадры — часть оформления, а не данные каталога,
 * поэтому они не зависят от доступности API и не ломают первый экран при недоступном бэкенде.
 */
import { withBasePath } from '@/shared/config/api';

export type HeroFrame = {
  /** Имя файла в `public/works/` без расширения. */
  slug: string;
  /** Короткая подпись: что на кадре. Используется как `alt` и в галерее. */
  caption: string;
  /** Категория для группировки в галерее. */
  category: 'Мужские' | 'Женские' | 'Детские';
};

/** Кадры героя: 3D-карусель. Порядок задаёт расстановку по кольцу. */
export const HERO_FRAMES: readonly HeroFrame[] = [
  { slug: 'hero-fade', caption: 'Мужская стрижка и укладка', category: 'Мужские' },
  { slug: 'w-airtouch', caption: 'AirTouch и мелирование', category: 'Женские' },
  { slug: 'm-beard', caption: 'Оформление бороды', category: 'Мужские' },
  { slug: 'w-bob', caption: 'Женское каре', category: 'Женские' },
  { slug: 'm-pompadour', caption: 'Классический помпадур', category: 'Мужские' },
  { slug: 'k-boy', caption: 'Детская стрижка', category: 'Детские' },
] as const;

/** Галерея «Наши работы»: шире героя, с подписями и категориями. */
export const WORK_FRAMES: readonly HeroFrame[] = [
  { slug: 'm-fade', caption: 'Мужской fade', category: 'Мужские' },
  { slug: 'w-airtouch', caption: 'AirTouch', category: 'Женские' },
  { slug: 'm-classic', caption: 'Классическая мужская стрижка', category: 'Мужские' },
  { slug: 'w-blond', caption: 'Тотал блонд', category: 'Женские' },
  { slug: 'm-pompadour', caption: 'Помпадур и укладка', category: 'Мужские' },
  { slug: 'w-bob', caption: 'Каре с полировкой', category: 'Женские' },
  { slug: 'm-crop', caption: 'Стрижка кроп', category: 'Мужские' },
  { slug: 'k-boy', caption: 'Детская стрижка', category: 'Детские' },
] as const;

/**
 * Путь к кадру в `public/works/` от корня сайта.
 *
 * `withBasePath` обязателен: Next добавляет `basePath` только к `<Link>` и маршрутам,
 * но не к произвольным `src` — при работе за прокси (code-server) статика уехала бы
 * по неверному адресу. В проде база пустая, поведение не меняется.
 */
export function frameSrc(slug: string): string {
  return withBasePath(`/works/${slug}.webp`);
}

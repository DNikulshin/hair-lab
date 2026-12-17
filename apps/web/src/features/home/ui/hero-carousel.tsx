import { HERO_FRAMES, frameSrc } from '../model/hero-frames';

/**
 * 3D-карусель героя на чистом CSS (без библиотек и без JS).
 *
 * Как устроено: кадры расставлены по кольцу (`rotateY` + `translateZ`), кольцо медленно
 * вращается CSS-анимацией `carousel-spin`. Это «витрина» первого экрана, а не управляемый
 * слайдер: у неё нет кнопок и логики, поэтому она не тянет ни зависимостей, ни клиентского JS.
 *
 * Доступность и производительность:
 * - `aria-hidden` на вращающемся кольце: это декор, а не контент; осмысленные подписи и
 *   alt-тексты живут в галерее «Наши работы» ниже, дублировать их здесь незачем.
 * - при `prefers-reduced-motion: reduce` анимация выключается (правило в `globals.css`),
 *   кольцо замирает статичным кадром — коллаж без движения.
 * - кадры грузятся `lazy`/`async`, первый — `eager`, чтобы не задерживать первый экран.
 * - обычный `<img>`, а не `next/image`: файлы уже нарезаны и сжаты в webp при подготовке
 *   (`public/works/`), оптимизатор Next тут только добавил бы проксирование через `/_next/image`.
 */
const FRAME_COUNT = HERO_FRAMES.length;

/** Угловой шаг между кадрами: 360° / N. Радиус подобран под ширину кадра на мобайле. */
const STEP_DEG = 360 / FRAME_COUNT;

export function HeroCarousel() {
  return (
    <div className="hero-carousel" aria-hidden="true">
      <div className="hero-carousel__ring">
        {HERO_FRAMES.map((frame, index) => (
          <figure
            key={frame.slug}
            className="hero-carousel__frame"
            style={{
              transform: `rotateY(${index * STEP_DEG}deg) translateZ(var(--carousel-radius))`,
            }}
          >
            <img
              src={frameSrc(frame.slug)}
              alt=""
              width={800}
              height={800}
              loading={index === 0 ? 'eager' : 'lazy'}
              decoding="async"
              className="size-full object-cover"
            />
          </figure>
        ))}
      </div>
    </div>
  );
}

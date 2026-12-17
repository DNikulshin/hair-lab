import { WORK_FRAMES, frameSrc } from '../model/hero-frames';

/**
 * Галерея «Наши работы» (ТЗ-1): сетка кадров с подписями и категориями.
 *
 * Кадры статичны (не из API) — это оформление, а не данные каталога, поэтому галерея
 * показывается всегда, даже когда каталог недоступен.
 *
 * Дисклеймер про ИИ обязателен: кадры сгенерированы (`scripts/gen-kaskad-photos.mjs`) и
 * не являются фото реальных работ салона. Убирать подпись нельзя — иначе витрина выдаёт
 * визуализацию темы за реальные фото.
 */
export function WorksGallery() {
  return (
    <>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {WORK_FRAMES.map((frame) => (
          <li key={frame.slug}>
            <figure className="flex h-full flex-col gap-2">
              <div className="overflow-hidden rounded-card border border-border">
                <img
                  src={frameSrc(frame.slug)}
                  alt={frame.caption}
                  width={800}
                  height={800}
                  loading="lazy"
                  decoding="async"
                  className="aspect-square w-full object-cover transition-transform duration-300 hover:scale-[1.04]"
                />
              </div>
              <figcaption className="flex flex-col gap-0.5">
                <span className="text-sm">{frame.caption}</span>
                <span className="text-xs uppercase tracking-[0.14em] text-muted">
                  {frame.category}
                </span>
              </figcaption>
            </figure>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted">
        Изображения сгенерированы ИИ и показывают стиль салона: это не фотографии реальных клиентов.
      </p>
    </>
  );
}

import { z } from 'zod';
import { idSchema } from '../common/ids';

/**
 * Фото мастера: загрузка, замена и удаление (issue #315, PR1 — хранилище и контракт).
 *
 * Один активный набор файлов на мастера: фото — не галерея, история версий не нужна.
 * Загрузка нового файла заменяет прежний, удаление снимает фото и возвращает карточку
 * к заглушке с инициалами.
 *
 * Почему контракт отдельный, а не в `catalog.contract`:
 * - каталог — публичное чтение без авторизации; здесь все операции закрыты сессией
 *   сотрудника (`hl_staff_session`) и относятся к админке;
 * - публичный `masterSchema` не трогаем: поле `photoUrl` там остаётся как есть, меняется
 *   только способ его заполнения. Правка обратно совместима (AGENTS.md, «Контракты»).
 *
 * Формат ответа — `{ master }`: клиент после операции получает актуальный `photoUrl`
 * без второго запроса.
 */

/**
 * Ширины вариантов, которые API нарезает из загруженного фото (WebP). Заказчик грузит
 * один файл, сайт получает `srcset` и отдаёт подходящий по ширине экрана. Порядок — по
 * возрастанию; основной вариант для `<img>` — 1024.
 */
export const MASTER_PHOTO_VARIANT_WIDTHS = [256, 512, 1024] as const;
export type MasterPhotoVariantWidth = (typeof MASTER_PHOTO_VARIANT_WIDTHS)[number];

/** Разрешённые типы загружаемого файла: то, что умеет декодировать sharp на входе. */
export const masterPhotoContentTypeSchema = z.enum(['image/webp', 'image/jpeg', 'image/png']);
export type MasterPhotoContentType = z.infer<typeof masterPhotoContentTypeSchema>;

/**
 * Ответ загрузки/замены и удаления фото: та же форма, что у карточки мастера в админке.
 * После удаления `photoUrl` отсутствует — web показывает заглушку с инициалами.
 */
export const masterPhotoResponseSchema = z.object({
  master: z.object({
    id: idSchema,
    fullName: z.string().min(1),
    bio: z.string().optional(),
    photoUrl: z.string().min(1).optional(),
  }),
});
export type MasterPhotoResponse = z.infer<typeof masterPhotoResponseSchema>;

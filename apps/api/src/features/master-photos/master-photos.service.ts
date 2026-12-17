import { createHash } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { MASTER_PHOTO_VARIANT_WIDTHS } from '@hair-lab/contracts';
import sharp, { type Metadata } from 'sharp';
import type { Db } from '../../shared/db';

/**
 * Хранилище и оптимизация фото мастеров (issue #315, PR1).
 *
 * Что происходит при загрузке: файл декодируется `sharp`, поворачивается по EXIF (телефон
 * часто пишет ориентацию в метаданные), метаданные срезаются (геолокация и прочее лишнее
 * в публичном файле ни к чему) и кодируется в **WebP** в нескольких ширинах
 * (`MASTER_PHOTO_VARIANT_WIDTHS`). Администратор грузит одно фото — сайт получает набор
 * `srcset`-вариантов и отдаёт нужный по ширине экрана.
 *
 * Почему оптимизация на загрузке, а не на отдаче (`next/image`): загрузка в админке — редкая
 * операция, показ — частая. Один раз потратить CPU на `sharp` дешевле, чем оптимизировать
 * на каждом запросе. Заранее нарезанные файлы раздаются статикой без CPU и не зависят от
 * конкретного клиента (будущий Expo возьмёт те же URL).
 *
 * Раскладка: `<uploadsDir>/masters/<masterId>-<width>.webp`. Имя — из id мастера, а не из
 * имени загрузки (оно недоверенное). В БД хранится URL варианта 1024 (основной, для `<img>`);
 * остальные варианты клиент выводит из него, подменяя ширину в имени файла — правило видно
 * из `masterPhotoVariantUrl`.
 *
 * Версии файлов: имя не меняется при замене, поэтому в URL добавляется `?v=<hash>` — иначе
 * браузер и промежуточные кэши отдали бы старое фото, а `Cache-Control: immutable` мешал бы
 * обновлению. Хэш считается от загруженного файла.
 */

/** Подкаталог для фото мастеров внутри `uploadsDir`. */
export const MASTER_PHOTO_SUBDIR = 'masters';

/** Публичный префикс, по которому раздаются файлы (проксируется nginx на api). */
export const MASTER_PHOTO_URL_PREFIX = '/api/media/masters';

/**
 * Префикс раздачи внутри API — публичный каталог (`/media`) без `/api`.
 *
 * Две вещи, которые обязан учитывать этот префикс (обе стоили 404 на стенде, #315):
 *
 * 1. nginx проксирует `/api/` со слэшем (`proxy_pass http://…_api/;`) и тем самым отрезает
 *    `/api` от пути — остальные маршруты API живут в корне (`/masters`, `/health`).
 * 2. `@fastify/static` с непустым `prefix` ищет файл **относительно `root`**, а не внутри
 *    подкаталога с именем префикса: `prefix: '/media/masters/'` заставил бы искать файл
 *    в корне `root`, а не в `root/masters`. Поэтому здесь ровно один сегмент — `media`,
 *    а `masters` остаётся частью пути внутри `UPLOADS_DIR` (`MASTER_PHOTO_SUBDIR`).
 *
 * Выводится из `MASTER_PHOTO_URL_PREFIX`, чтобы два префикса не разъехались: это одно
 * решение о маршрутизации. Связь закреплена тестами (`master-photos.media.test.ts`).
 */
export const MASTER_PHOTO_STATIC_PREFIX: string = MASTER_PHOTO_URL_PREFIX.startsWith('/api/')
  ? `/${MASTER_PHOTO_URL_PREFIX.slice('/api/'.length).split('/')[0]}/`
  : `/${MASTER_PHOTO_URL_PREFIX.split('/')[1]}/`;

/** Ширина основного варианта (для `<img>` без srcset). Входит в `MASTER_PHOTO_VARIANT_WIDTHS`. */
const PRIMARY_WIDTH = 1024;

/**
 * Ошибка декодирования изображения: клиент прислал файл, который `sharp` не смог прочитать.
 * Маршрут превращает её в 400 `validation_error`.
 */
export class UnsuitableImageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsuitableImageError';
  }
}

/**
 * Изображение декодировалось, но слишком узкое: ни одного варианта не получится.
 * Отдельно от `UnsuitableImageError`: администратору важен не «битый файл», а «возьмите фото
 * шире» — это разные действия (перезагрузить тот же файл против выбрать другой).
 */
export class ImageTooSmallError extends UnsuitableImageError {
  constructor(readonly width: number) {
    super(`изображение слишком узкое: ${width}px`);
    this.name = 'ImageTooSmallError';
  }
}

/** URL варианта фото с меткой версии содержимого. */
export function masterPhotoVariantUrl(masterId: string, width: number, version: string): string {
  return `${MASTER_PHOTO_URL_PREFIX}/${masterId}-${width}.webp?v=${version}`;
}

/** Абсолютный путь к файлу варианта на диске. */
function variantPath(uploadsDir: string, masterId: string, width: number): string {
  return join(uploadsDir, MASTER_PHOTO_SUBDIR, `${masterId}-${width}.webp`);
}

/** Основной вариант: ровно `PRIMARY_WIDTH`, если исходник не уже; иначе — самый широкий из влезающих. */
function primaryWidthFor(sourceWidth: number): number {
  const fits = MASTER_PHOTO_VARIANT_WIDTHS.filter((width) => width <= sourceWidth);
  if (fits.length === 0) return MASTER_PHOTO_VARIANT_WIDTHS[0];
  return fits.includes(PRIMARY_WIDTH) ? PRIMARY_WIDTH : Math.max(...fits);
}

/**
 * Нарезать варианты в WebP и вернуть основной `photoUrl`.
 *
 * `failOn: 'none'` — битые и нестандартные JPEG с телефонов всё равно декодируются.
 * `.rotate()` без аргумента применяет EXIF-ориентацию и не переносит метаданные в выход,
 * поэтому геолокация и прочее из исходника в публичный файл не попадают.
 */
export async function optimizeMasterPhoto(
  uploadsDir: string,
  masterId: string,
  data: Buffer,
): Promise<string> {
  const dir = join(uploadsDir, MASTER_PHOTO_SUBDIR);
  await mkdir(dir, { recursive: true });

  const base = sharp(data, { failOn: 'none' }).rotate();
  let metadata: Metadata;
  try {
    metadata = await base.metadata();
  } catch (error) {
    // `sharp` бросает на не-изображении уже на чтении метаданных — приводим к своему типу,
    // чтобы маршрут отличал «плохой файл» (400) от внутренней ошибки (500).
    throw new UnsuitableImageError(
      error instanceof Error ? error.message : 'не удалось прочитать изображение',
    );
  }
  if (metadata.width === undefined || metadata.height === undefined) {
    throw new UnsuitableImageError('не удалось прочитать размеры изображения');
  }
  // Исходник уже минимального варианта: ни один файл не сохранится (всё ниже — только апскейл,
  // который запрещён), а `primaryWidthFor` вернул бы URL на несуществующий файл. Лучше явный
  // отказ с понятным текстом, чем успешный ответ и битая картинка в каталоге.
  const minWidth = MASTER_PHOTO_VARIANT_WIDTHS[0];
  if (metadata.width < minWidth) {
    throw new ImageTooSmallError(metadata.width);
  }

  for (const width of MASTER_PHOTO_VARIANT_WIDTHS) {
    const target = variantPath(uploadsDir, masterId, width);
    // Вариант шире исходника — апскейл: бесполезен и только раздувает файл (и кэш). Удаляем
    // на случай, если предыдущее фото было шире: иначе остался бы устаревший вариант.
    if (width > metadata.width) {
      await rm(target, { force: true });
      continue;
    }
    const buffer = await base
      .clone()
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
    // Временный файл рядом с целевым, затем `rename` в пределах одной ФС: читающий запрос
    // не увидит недописанный файл, а параллельная загрузка того же мастера не побьёт его.
    const temp = `${target}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(temp, buffer);
    await rename(temp, target);
  }

  const version = createHash('sha256').update(data).digest('hex').slice(0, 8);
  return masterPhotoVariantUrl(masterId, primaryWidthFor(metadata.width), version);
}

/**
 * Сохранить фото мастера: оптимизировать и обновить `photo_url`.
 * Мастер должен существовать — маршрут проверяет это до вызова, чтобы не плодить файлы на 404.
 */
export async function saveMasterPhoto(
  db: Db,
  uploadsDir: string,
  masterId: string,
  data: Buffer,
): Promise<string> {
  const photoUrl = await optimizeMasterPhoto(uploadsDir, masterId, data);
  await db.master.update({ where: { id: masterId }, data: { photoUrl } });
  return photoUrl;
}

/** Удалить все варианты фото с диска и очистить `photo_url`. Идемпотентно. */
export async function removeMasterPhoto(
  db: Db,
  uploadsDir: string,
  masterId: string,
): Promise<void> {
  await Promise.all(
    MASTER_PHOTO_VARIANT_WIDTHS.map((width) =>
      rm(variantPath(uploadsDir, masterId, width), { force: true }),
    ),
  );
  await db.master.update({ where: { id: masterId }, data: { photoUrl: null } });
}

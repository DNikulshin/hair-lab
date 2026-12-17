import {
  MASTER_PHOTO_VARIANT_WIDTHS,
  type MasterPhotoVariantWidth,
} from '../admin/master-photo.contract';

/**
 * Варианты фото мастера для `srcset` (issue #315, часть 3).
 *
 * API нарезает из загруженного фото несколько ширин и хранит в БД URL одного варианта
 * (основной, 1024). Остальные варианты клиент выводит из него: имя файла — `<id>-<width>.webp`,
 * поэтому достаточно подставить другую ширину, не делая второй запрос и не меняя контракт
 * каталога.
 *
 * Почему здесь, а не в web: правило вывода варианта — часть контракта хранилища (рядом с тем
 * же объявлены ширины), и оно понадобится будущему мобильному клиенту. Зависимостей нет —
 * только строки, поэтому ограничения пакета (`AGENTS.md`, «Контракты») соблюдены.
 *
 * Что важно знать про неполный набор: если исходник был уже 1024, API не создаёт более широких
 * вариантов (апскейл запрещён), и часть ссылок в `srcset` будет отдавать 404. Браузер в этом
 * случае просто переберёт следующий кандидат, но лишний запрос остаётся лишним — поэтому
 * ширина основного варианта вычисляется из `photoUrl`, и `srcset` обрезается по ней.
 * Если URL не разбирается по ожидаемой форме, возвращаем `null`: показать один основной
 * вариант честнее, чем собрать `srcset` с битыми ссылками.
 */

/** Имя файла варианта: `<masterId>-<width>.webp` — по этому шаблону API раскладывает файлы. */
const VARIANT_FILE = /^(.+)-(\d+)\.webp$/;

/** Разобранный URL варианта: каталог, идентификатор мастера, ширина и метка версии. */
interface ParsedPhotoUrl {
  /** Путь до имени файла, включая завершающий `/`. */
  dir: string;
  masterId: string;
  /** Ширина, зашитая в имени файла: именно она гарантированно существует на диске. */
  width: number;
  /** Метка версии без `?`; пустая строка, если её нет. */
  version: string;
}

/**
 * Разбирает URL варианта фото.
 * @param photoUrl сохранённый URL, например `/api/media/masters/<id>-1024.webp?v=abcd1234`
 * @returns части URL или `null`, если форма незнакомая
 */
function parsePhotoUrl(photoUrl: string): ParsedPhotoUrl | null {
  const queryIndex = photoUrl.indexOf('?');
  const path = queryIndex === -1 ? photoUrl : photoUrl.slice(0, queryIndex);
  const version = queryIndex === -1 ? '' : photoUrl.slice(queryIndex + 1);

  const slash = path.lastIndexOf('/');
  if (slash <= 0) return null;

  const match = VARIANT_FILE.exec(path.slice(slash + 1));
  if (match === null) return null;

  const masterId = match[1];
  const width = Number(match[2]);
  if (masterId === undefined || !Number.isInteger(width) || width <= 0) return null;

  return { dir: path.slice(0, slash + 1), masterId, width, version };
}

/**
 * Наборы `srcset` для фото мастера.
 *
 * Варианты ограничиваются шириной сохранённого файла: более широких на диске нет (апскейл
 * запрещён при загрузке), и ссылка на них дала бы 404.
 *
 * @param photoUrl URL основного варианта из каталога (`master.photoUrl`)
 * @returns `{ src, srcSet }` или `null`, если фото нет либо URL не разбирается
 */
export function masterPhotoSources(
  photoUrl: string | undefined,
): { src: string; srcSet: string } | null {
  if (photoUrl === undefined || photoUrl.length === 0) return null;

  const parsed = parsePhotoUrl(photoUrl);
  if (parsed === null) return null;

  const suffix = parsed.version.length > 0 ? `?${parsed.version}` : '';
  const available = MASTER_PHOTO_VARIANT_WIDTHS.filter((width) => width <= parsed.width);
  // Ни одного влезающего варианта быть не может: файл с шириной `parsed.width` уже существует.
  const widths = available.length > 0 ? available : [parsed.width];

  const srcSet = widths
    .map((width) => `${parsed.dir}${parsed.masterId}-${width}.webp${suffix} ${width}w`)
    .join(', ');

  return { src: photoUrl, srcSet };
}

/**
 * Значение `sizes` для аватара в карточке каталога: 56 px (`size-14`) при любой ширине экрана.
 *
 * Без `sizes` браузер считает, что картинка занимает всю ширину вьюпорта, и всегда берёт самый
 * широкий вариант — то есть лишний трафик там, где хватило бы 256 px.
 */
export const MASTER_PHOTO_SIZES = '56px';

/** Ширины, доступные для конкретного фото: используется и `srcset`, и тестами. */
export function masterPhotoWidths(photoUrl: string | undefined): MasterPhotoVariantWidth[] {
  if (photoUrl === undefined) return [];
  const parsed = parsePhotoUrl(photoUrl);
  if (parsed === null) return [];

  const available = MASTER_PHOTO_VARIANT_WIDTHS.filter((width) => width <= parsed.width);
  return available.length > 0 ? [...available] : [];
}

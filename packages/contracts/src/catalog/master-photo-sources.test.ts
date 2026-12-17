import { describe, expect, it } from 'vitest';
import { masterPhotoSources, masterPhotoWidths, MASTER_PHOTO_SIZES } from './master-photo-sources';

/**
 * Тесты вывода вариантов фото для `srcset` (issue #315, часть 3).
 *
 * Проверяем форму результата и, главное, обрезку набора: более широких вариантов на диске нет
 * (при загрузке апскейл запрещён), и ссылка на них дала бы 404.
 */

const MASTER_ID = '33333333-3333-4333-8333-333333333333';
const BASE = `/api/media/masters/${MASTER_ID}`;

describe('masterPhotoSources', () => {
  it('собирает srcset из всех ширин с меткой версии', () => {
    const result = masterPhotoSources(`${BASE}-1024.webp?v=abcd1234`);

    expect(result).toEqual({
      src: `${BASE}-1024.webp?v=abcd1234`,
      srcSet: [
        `${BASE}-256.webp?v=abcd1234 256w`,
        `${BASE}-512.webp?v=abcd1234 512w`,
        `${BASE}-1024.webp?v=abcd1234 1024w`,
      ].join(', '),
    });
  });

  it('работает без метки версии', () => {
    const result = masterPhotoSources(`${BASE}-1024.webp`);
    expect(result?.srcSet).toBe(
      [`${BASE}-256.webp 256w`, `${BASE}-512.webp 512w`, `${BASE}-1024.webp 1024w`].join(', '),
    );
  });

  it('обрезает набор по ширине сохранённого файла: апскейла на диске нет', () => {
    // Фото было 600 px: API создал 256 и 512, вариант 1024 не существует.
    const result = masterPhotoSources(`${BASE}-512.webp?v=deadbeef`);

    expect(result?.srcSet).toBe(
      [`${BASE}-256.webp?v=deadbeef 256w`, `${BASE}-512.webp?v=deadbeef 512w`].join(', '),
    );
    expect(result?.srcSet).not.toContain('-1024.webp');
  });

  it('для узкого фото оставляет только его собственный вариант', () => {
    const result = masterPhotoSources(`${BASE}-256.webp`);
    expect(result?.srcSet).toBe(`${BASE}-256.webp 256w`);
  });

  it('без фото возвращает null', () => {
    expect(masterPhotoSources(undefined)).toBeNull();
    expect(masterPhotoSources('')).toBeNull();
  });

  it('на незнакомой форме URL не выдумывает ссылки', () => {
    // Чужой формат (например, внешний CDN) — лучше один основной вариант, чем битый srcset.
    expect(masterPhotoSources('https://cdn.example.com/photo.jpg')).toBeNull();
    expect(masterPhotoSources('/api/media/masters/without-width.webp')).toBeNull();
    expect(masterPhotoSources('/api/media/masters/abc.webp')).toBeNull();
  });

  it('сохраняет основной src как есть', () => {
    const url = `${BASE}-512.webp?v=1a2b3c4d`;
    expect(masterPhotoSources(url)?.src).toBe(url);
  });
});

describe('masterPhotoWidths', () => {
  it('перечисляет ширины, доступные для этого фото', () => {
    expect(masterPhotoWidths(`${BASE}-1024.webp`)).toEqual([256, 512, 1024]);
    expect(masterPhotoWidths(`${BASE}-512.webp`)).toEqual([256, 512]);
    expect(masterPhotoWidths(`${BASE}-256.webp`)).toEqual([256]);
  });

  it('без фото и на незнакомом URL — пустой список', () => {
    expect(masterPhotoWidths(undefined)).toEqual([]);
    expect(masterPhotoWidths('/other/path.png')).toEqual([]);
  });
});

describe('MASTER_PHOTO_SIZES', () => {
  it('описывает аватар карточки: 56 px', () => {
    expect(MASTER_PHOTO_SIZES).toBe('56px');
  });
});

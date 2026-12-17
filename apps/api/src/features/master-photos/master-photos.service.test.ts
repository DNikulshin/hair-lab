import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MASTER_PHOTO_VARIANT_WIDTHS } from '@hair-lab/contracts';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '../../shared/db';
import {
  MASTER_PHOTO_SUBDIR,
  MASTER_PHOTO_URL_PREFIX,
  masterPhotoVariantUrl,
  optimizeMasterPhoto,
  removeMasterPhoto,
  saveMasterPhoto,
  UnsuitableImageError,
} from './master-photos.service';

/**
 * Тесты оптимизации и хранения фото мастера (issue #315, PR1).
 *
 * Без БД и сети: `sharp` создаёт изображения в памяти, `Db` — минимальный стаб с одним методом
 * `master.update`, каталог вывода — временный (удаляется после каждого теста).
 *
 * Проверяем то, что дорого ловить глазами: нарезку вариантов и их реальные размеры, отказ
 * на не-картинке, отсутствие апскейла, замену/удаление файлов и метку версии в URL.
 */

const MASTER_ID = '00000000-0000-4000-8000-000000000001';

/** Создать тестовое изображение заданной ширины (JPEG — как приходит с телефона). */
async function makeImage(width: number, height: number): Promise<Buffer> {
  return sharp({
    create: { width, height, channels: 3, background: { r: 40, g: 30, b: 20 } },
  })
    .jpeg()
    .toBuffer();
}

/** Стаб `Db`: только тот метод, который зовёт сервис. Возвращает переданный `data`. */
function stubDb(): { db: Db; update: ReturnType<typeof vi.fn> } {
  const update = vi.fn(async ({ data }: { data: { photoUrl: string | null } }) => data);
  return { db: { master: { update } } as unknown as Db, update };
}

/** Ширина и формат файла варианта на диске; `null`, если файла нет. */
async function variantInfo(
  dir: string,
  width: number,
): Promise<{ width: number; height: number; format: string } | null> {
  const path = join(dir, MASTER_PHOTO_SUBDIR, `${MASTER_ID}-${width}.webp`);
  try {
    await stat(path);
  } catch {
    return null;
  }
  const meta = await sharp(await readFile(path)).metadata();
  return { width: meta.width ?? 0, height: meta.height ?? 0, format: meta.format ?? '' };
}

describe('optimizeMasterPhoto', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'master-photo-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('нарезает все варианты, не превышающие исходник, в webp', async () => {
    const source = await makeImage(1200, 1600);
    const url = await optimizeMasterPhoto(dir, MASTER_ID, source);

    for (const width of MASTER_PHOTO_VARIANT_WIDTHS) {
      const info = await variantInfo(dir, width);
      expect(info, `вариант ${width}`).not.toBeNull();
      expect(info?.format).toBe('webp');
      expect(info?.width).toBe(width);
    }

    // Основной URL — вариант 1024 с меткой версии.
    expect(url).toMatch(
      new RegExp(`^${MASTER_PHOTO_URL_PREFIX}/${MASTER_ID}-1024\\.webp\\?v=[0-9a-f]{8}$`),
    );
  });

  it('не делает апскейл: варианты шире исходника не создаются', async () => {
    const source = await makeImage(300, 300);
    const url = await optimizeMasterPhoto(dir, MASTER_ID, source);

    expect(await variantInfo(dir, 256)).not.toBeNull();
    expect(await variantInfo(dir, 512)).toBeNull();
    expect(await variantInfo(dir, 1024)).toBeNull();
    // Основным становится ближайший меньший существующий вариант.
    expect(url).toContain(`${MASTER_ID}-256.webp`);
  });

  it('отклоняет файл, который не является изображением', async () => {
    const notAnImage = Buffer.from('это точно не картинка, а просто текст');
    await expect(optimizeMasterPhoto(dir, MASTER_ID, notAnImage)).rejects.toBeInstanceOf(
      UnsuitableImageError,
    );
  });

  it('метка версии зависит от содержимого: разные файлы — разный URL', async () => {
    const first = await optimizeMasterPhoto(dir, MASTER_ID, await makeImage(600, 600));
    const second = await optimizeMasterPhoto(dir, MASTER_ID, await makeImage(601, 601));
    expect(first).not.toBe(second);
  });
});

describe('saveMasterPhoto / removeMasterPhoto', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'master-photo-db-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('save сохраняет файлы и пишет photoUrl в БД', async () => {
    const { db, update } = stubDb();
    const url = await saveMasterPhoto(db, dir, MASTER_ID, await makeImage(1024, 1024));

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: MASTER_ID }, data: { photoUrl: url } }),
    );
    expect(await variantInfo(dir, 1024)).not.toBeNull();
  });

  it('remove стирает все варианты и очищает photoUrl (идемпотентно)', async () => {
    const { db, update } = stubDb();
    await saveMasterPhoto(db, dir, MASTER_ID, await makeImage(1024, 1024));

    await removeMasterPhoto(db, dir, MASTER_ID);
    for (const width of MASTER_PHOTO_VARIANT_WIDTHS) {
      expect(await variantInfo(dir, width)).toBeNull();
    }
    expect(update).toHaveBeenLastCalledWith({
      where: { id: MASTER_ID },
      data: { photoUrl: null },
    });

    // Повторный вызов — не ошибка (файлов уже нет).
    await expect(removeMasterPhoto(db, dir, MASTER_ID)).resolves.toBeUndefined();
  });
});

describe('masterPhotoVariantUrl', () => {
  it('строит путь с шириной и версией', () => {
    expect(masterPhotoVariantUrl('abc', 512, 'deadbeef')).toBe(
      `${MASTER_PHOTO_URL_PREFIX}/abc-512.webp?v=deadbeef`,
    );
  });
});

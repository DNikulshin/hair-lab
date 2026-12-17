import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MASTER_PHOTO_STATIC_PREFIX, MASTER_PHOTO_SUBDIR } from '../features/master-photos';
import { env } from '../shared/config/env';
import type { Db } from '../shared/db';
import { buildServer } from './build-server';

/**
 * Раздача фото мастера статикой (issue #315, PR2).
 *
 * Что здесь ловится (регрессия с реального стенда): файл лежал в томе, `GET` локально отвечал 200,
 * а снаружи — 404. Причина была в несовпадении префиксов: nginx проксирует `/api/` со слэшем
 * и отрезает `/api`, а статика регистрировалась под `/api/media/`, то есть маршрут не совпадал
 * с тем, что реально приходило. Тест бьёт по пути **без** `/api` — ровно так, как это делает
 * nginx, — и проверяет и тело, и заголовки кэша.
 *
 * Каталог раздачи задан в `vitest.config.ts`: `env` читает `UPLOADS_DIR` при импорте, поэтому
 * внутри теста выставить переменную нельзя (без этого тест писал бы в `apps/api/uploads`).
 *
 * БД подменена стабом — в сеть и в базу тест не ходит.
 */

const MASTER_ID = '00000000-0000-4000-8000-000000000001';

const fakeDb = {
  master: { findUnique: async () => null, update: async () => ({}) },
  $queryRaw: async () => {
    throw new Error('db unavailable (injected)');
  },
  $disconnect: async () => {},
} as unknown as Db;

const app = await buildServer({ db: fakeDb });

/** Содержимое файла-заглушки: раздача не декодирует картинку, важен сам факт отдачи. */
const FILE_BODY = Buffer.from('fake-webp-body-for-serve-test');

beforeAll(async () => {
  const dir = join(env.UPLOADS_DIR, MASTER_PHOTO_SUBDIR);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, `${MASTER_ID}-256.webp`), FILE_BODY);
});

afterAll(async () => {
  await app.close();
});

describe('раздача фото мастера', () => {
  // Путь так, как его строит nginx: снимает `/api` с публичного URL.
  const servePath = (file: string) => `${MASTER_PHOTO_STATIC_PREFIX}${MASTER_PHOTO_SUBDIR}/${file}`;

  it('отдаёт файл по пути, который приходит от nginx (без `/api`)', async () => {
    const response = await app.inject({
      method: 'GET',
      url: servePath(`${MASTER_ID}-256.webp`),
    });

    expect(response.statusCode).toBe(200);
    expect(response.rawPayload.equals(FILE_BODY)).toBe(true);
    expect(response.headers['content-type']).toBe('image/webp');
    // URL несёт `?v=<hash>`, поэтому ответ можно кэшировать вечно (#315).
    expect(response.headers['cache-control']).toContain('immutable');
  });

  it('отдаёт файл и с меткой версии в запросе', async () => {
    const response = await app.inject({
      method: 'GET',
      url: servePath(`${MASTER_ID}-256.webp?v=deadbeef`),
    });

    expect(response.statusCode).toBe(200);
    expect(response.rawPayload.equals(FILE_BODY)).toBe(true);
  });

  it('не отдаёт несуществующий вариант — 404, а не 200 с пустым телом', async () => {
    const response = await app.inject({
      method: 'GET',
      url: servePath(`${MASTER_ID}-1024.webp`),
    });

    expect(response.statusCode).toBe(404);
  });

  it('не даёт выйти за пределы каталога раздачи', async () => {
    // Обход каталога: `@fastify/static` обязан отказать, а не отдать файл из корня тома.
    const response = await app.inject({
      method: 'GET',
      url: `${MASTER_PHOTO_STATIC_PREFIX}..%2F..%2Fpackage.json`,
    });

    expect(response.statusCode).not.toBe(200);
  });
});

/**
 * Проверка, что префикс статики — именно то, что приходит от nginx.
 *
 * Это дубль unit-теста сервиса, но здесь он рядом с рабочим сервером: если кто-то вернёт
 * `/api` в префикс или добавит в него лишний сегмент, упадёт и он, и раздача выше — причина
 * будет видна сразу.
 */
describe('префикс раздачи', () => {
  it('не содержит `/api` и подкаталога masters', () => {
    expect(MASTER_PHOTO_STATIC_PREFIX).toBe('/media/');
    expect(MASTER_PHOTO_STATIC_PREFIX.startsWith('/api')).toBe(false);
  });
});

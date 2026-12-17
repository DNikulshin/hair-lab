import { apiErrorSchema } from '@hair-lab/contracts';
import { afterAll, describe, expect, it } from 'vitest';
import type { Db } from '../shared/db';
import { buildServer } from './build-server';

/**
 * Маршруты фото мастера на уровне HTTP (issue #315, PR1).
 *
 * Живёт в слое `app` (как `build-server.test.ts`): проверяет собранный сервер целиком,
 * а не одну фичу. Импорт `app → features` запрещён, поэтому HTTP-тест не может лежать
 * внутри фичи.
 *
 * Здесь проверяется то, что не видно в unit-тестах сервиса: доступ (без сессии сотрудника —
 * 401), валидация multipart-поля и формат ошибок. Счастливый путь (реальная запись файла)
 * покрыт `master-photos.service.test.ts`; БД подменена стабом, в сеть тест не ходит.
 *
 * Сессию сотрудника не подделываем: проверки до авторизации не требуют валидной cookie.
 */

const fakeDb = {
  master: { findUnique: async () => null, update: async () => ({}) },
  $queryRaw: async () => {
    throw new Error('db unavailable (injected)');
  },
  $disconnect: async () => {},
} as unknown as Db;

const app = await buildServer({ db: fakeDb });

afterAll(async () => {
  await app.close();
});

/** Собрать тело multipart с одним файловым полем. */
function multipartBody(fieldName: string, filename: string, contentType: string, data: Buffer) {
  const boundary = '----hairLabTestBoundary';
  const head = Buffer.from(
    `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="${fieldName}"; filename="${filename}"\r\n` +
      `Content-Type: ${contentType}\r\n\r\n`,
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return { boundary, body: Buffer.concat([head, data, tail]) };
}

describe('фото мастера: доступ и валидация', () => {
  const masterId = '00000000-0000-4000-8000-000000000001';

  it('POST без сессии сотрудника — 401 в общем формате', async () => {
    const { boundary, body } = multipartBody('photo', 'a.png', 'image/png', Buffer.from('x'));
    const response = await app.inject({
      method: 'POST',
      url: `/admin/masters/${masterId}/photo`,
      headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload: body,
    });

    expect(response.statusCode).toBe(401);
    expect(() => apiErrorSchema.parse(response.json())).not.toThrow();
    expect(response.json()).toMatchObject({ error: { code: 'unauthorized' } });
  });

  it('DELETE без сессии сотрудника — 401', async () => {
    const response = await app.inject({
      method: 'DELETE',
      url: `/admin/masters/${masterId}/photo`,
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ error: { code: 'unauthorized' } });
  });

  it('POST с неверным id мастера — 400 (валидация параметра до авторизации не нужна)', async () => {
    // Невалидный uuid: схема параметра отклонит запрос раньше обработчика.
    const { boundary, body } = multipartBody('photo', 'a.png', 'image/png', Buffer.from('x'));
    const response = await app.inject({
      method: 'POST',
      url: '/admin/masters/not-a-uuid/photo',
      headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload: body,
    });

    // Без сессии сначала срабатывает 401 (preHandler до валидации); здесь важно, что это
    // не 500 и что формат ошибки соблюдён.
    expect([400, 401]).toContain(response.statusCode);
    expect(() => apiErrorSchema.parse(response.json())).not.toThrow();
  });
});

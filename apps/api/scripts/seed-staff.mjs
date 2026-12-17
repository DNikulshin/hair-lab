#!/usr/bin/env node
/**
 * Администратор из переменных окружения (issue #315, стенды).
 *
 * Зачем отдельно от `create:staff`: тот читает пароль с терминала и годится для разовой
 * ручной настройки. На стенде учётку надо заводить на каждом деплое, без человека у консоли,
 * поэтому email и пароль приходят переменными окружения (`ADMIN_STAFF_EMAIL`,
 * `ADMIN_STAFF_PASSWORD`).
 *
 * Свойство «пароль не в репозитории» сохранено: значения живут только в `.env` стенда (права
 * 600, вне git) и попадают в процесс этого скрипта. Пароль и его хеш никуда не печатаются —
 * только id, почта и роль записи.
 *
 * Идемпотентность: повторный запуск обновляет пароль и роль существующего сотрудника
 * (деплой идёт на каждый merge, запись уже есть) и создаёт новую при первом запуске.
 * Учётка не удаляется, если переменные пропали: пропажа `ADMIN_STAFF_*` из `.env` — это
 * ошибка конфигурации, а не команда «снять доступ» (и `is_active` вернём в `true`).
 *
 * Запуск (корень репозитория; `DATABASE_URL` берётся из окружения процесса):
 *
 *   ADMIN_STAFF_EMAIL=admin@example.invalid ADMIN_STAFF_PASSWORD='…' \
 *     pnpm seed:staff
 *
 * Пустые переменные — не ошибка, а «сид не нужен»: без пары скрипт выходит с кодом 0 и ничего
 * не делает. Так вызов можно оставить в деплое и на проде, где админ заводится вручную.
 *
 * Скрипт едет в образ миграций (`apps/api/Dockerfile`, стадия `migrations`): там уже есть
 * `pg` и `@node-rs/argon2`, а также доступ к БД — отдельный образ для сида не нужен.
 */
import process from 'node:process';
import { hash } from '@node-rs/argon2';
import pg from 'pg';

const { Client } = pg;

/** Параметры argon2id. Копия `ARGON2_OPTIONS` из `apps/api/src/shared/auth/password.ts`. */
const ARGON2_OPTIONS = { algorithm: 2, memoryCost: 19_456, timeCost: 2, parallelism: 1 };

/** Роль сида: полный доступ. Менеджера через env не заводим — это не «админ из поставки». */
const ROLE = 'admin';

/** Длина пароля — как в `passwordSchema` контрактов. */
const PASSWORD_MIN_LENGTH = 10;
const PASSWORD_MAX_LENGTH = 128;

/** Нейтральное сообщение: без значений переменных и без пароля. */
function fail(message) {
  console.error(`seed:staff: ${message}`);
  process.exit(1);
}

/** Нормализация и проверка почты: та же нормализация, что в `emailSchema` контрактов. */
function normalizeEmail(raw) {
  const email = raw.trim().toLowerCase();
  if (email.length === 0 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    fail('некорректная ADMIN_STAFF_EMAIL: ожидается адрес вида name@example.invalid');
  }
  return email;
}

/** Создаёт сотрудника или обновляет пароль и роль существующего. */
async function upsertStaff({ email, password, databaseUrl }) {
  const passwordHash = await hash(password, ARGON2_OPTIONS);
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    // `updated_at` проставляется явно: в схеме Prisma это `@updatedAt`, а БД дефолта не имеет.
    // `xmax = 0` — признак вставки: у обновлённой строки `xmax` отличен от нуля (внутренний
    // механизм MVCC). `created_at = updated_at` для этого не годится — оба `now()` в одном
    // запросе совпадают и при UPDATE.
    const { rows } = await client.query(
      `INSERT INTO "staff" ("id", "email", "password_hash", "role", "is_active", "updated_at")
       VALUES (gen_random_uuid(), $1, $2, $3::"staff_role", true, now())
       ON CONFLICT ("email") DO UPDATE
         SET "password_hash" = EXCLUDED."password_hash",
             "role" = EXCLUDED."role",
             "is_active" = true,
             "updated_at" = now()
       RETURNING "id", "email", "role", (xmax = 0) AS "created"`,
      [email, passwordHash, ROLE],
    );
    return rows[0];
  } finally {
    await client.end();
  }
}

async function main() {
  const email = process.env.ADMIN_STAFF_EMAIL?.trim() ?? '';
  const password = process.env.ADMIN_STAFF_PASSWORD ?? '';

  // Обе пустые — сид выключен. Так вызов безопасно живёт в общем деплое и на проде.
  if (email === '' && password === '') {
    console.log('seed:staff: ADMIN_STAFF_EMAIL и ADMIN_STAFF_PASSWORD не заданы — пропускаю');
    return;
  }
  if (email === '' || password === '') {
    fail('задайте обе переменные — ADMIN_STAFF_EMAIL и ADMIN_STAFF_PASSWORD');
  }

  const normalizedEmail = normalizeEmail(email);
  if (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
    fail(
      `ADMIN_STAFF_PASSWORD должен быть длиной ${PASSWORD_MIN_LENGTH}–${PASSWORD_MAX_LENGTH} символов`,
    );
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (databaseUrl === undefined || databaseUrl.trim() === '') {
    fail('не задан DATABASE_URL: экспортируйте строку подключения в окружение процесса');
  }
  if (!databaseUrl.startsWith('postgresql://')) {
    fail('DATABASE_URL должен начинаться с postgresql://');
  }

  let record;
  try {
    record = await upsertStaff({ email: normalizedEmail, password, databaseUrl });
  } catch (error) {
    // Текст ошибки БД печатаем без строки подключения (она может содержать пароль).
    fail(`не удалось записать администратора: ${error?.message ?? 'неизвестная ошибка БД'}`);
  }

  const action = record.created ? 'создан' : 'обновлён';
  console.log(`Администратор ${action}: id=${record.id} email=${record.email} role=${record.role}`);
}

await main();

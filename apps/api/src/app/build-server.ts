import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { adminAppointmentsRoutes } from '../features/admin-appointments';
import { adminRefundsRoutes } from '../features/admin-refunds';
import {
  authRoutes,
  createMagicLinkTemplate,
  createTokenDeliveryRegistry,
  MAGIC_LINK_TYPE,
} from '../features/auth';
import {
  accountBookingsRoutes,
  bookingRoutes,
  createBookingCancellationTemplate,
  createBookingConfirmationTemplate,
  BOOKING_CANCELLATION_TYPE,
  BOOKING_CONFIRMATION_TYPE,
  type CreateBookingPaymentsOptions,
} from '../features/bookings';
import { catalogRoutes } from '../features/catalog';
import { healthRoutes } from '../features/health';
import { masterPhotosRoutes, MASTER_PHOTO_STATIC_PREFIX } from '../features/master-photos';
import { createYookassaClient, paymentsPlugin, type PaymentGateway } from '../features/payments';
import { staffAuthRoutes } from '../features/staff-auth';
import { authPlugin, createOriginAllowList } from '../shared/auth';
import { env } from '../shared/config/env';
import { dbPlugin, type Db } from '../shared/db';
import {
  createPrismaOutboxStore,
  createSmtpTransport,
  emailPlugin,
  type EmailTemplateRegistry,
} from '../shared/email';
import { registerErrorHandler } from '../shared/http/error-handler';
import { createLoggerOptions } from '../shared/logging/logger';

/**
 * Опции сборки: режим оплаты и шлюз подменяются в тестах, без мутации `process.env`.
 * Всё, что не передано, берётся из окружения (`shared/config/env`).
 */
export interface BuildServerOptions {
  /**
   * Клиент БД. Подменяется в тестах композиции, без сети; по умолчанию —
   * клиент Prisma на `DATABASE_URL` из окружения.
   */
  db?: Db;
  payments?: {
    /** Включена ли оплата записи. По умолчанию — `PAYMENTS_MODE != 'off'`. */
    enabled?: boolean;
    /** Шлюз платежей. По умолчанию — клиент ЮKassa на ключах магазина из окружения. */
    gateway?: PaymentGateway;
  };
}

/**
 * Композиционный корень: здесь собирается сервер и регистрируются фичи.
 * Бизнес-логики в `app` нет. Фича — инкапсулированный Fastify-плагин.
 *
 * Реестр шаблонов писем собирается здесь же: `shared` не импортирует `features`,
 * поэтому плагин почты получает шаблоны опцией.
 */
export async function buildServer(options: BuildServerOptions = {}) {
  const paymentsEnabled = options.payments?.enabled ?? env.paymentsEnabled;
  // Шлюз создаётся один раз на процесс и только при включённой оплате: без ключей
  // магазина клиент ЮKassa бессмысленен, а в режиме `off` никто его не вызывает.
  const paymentGateway: PaymentGateway | null = paymentsEnabled
    ? (options.payments?.gateway ??
      createYookassaClient({
        shopId: env.YOOKASSA_SHOP_ID,
        secretKey: env.YOOKASSA_SECRET_KEY,
        apiUrl: env.YOOKASSA_API_URL,
      }))
    : null;
  const bookingPayments: CreateBookingPaymentsOptions | undefined =
    paymentGateway === null
      ? undefined
      : { gateway: paymentGateway, returnUrl: env.YOOKASSA_RETURN_URL };

  const app = Fastify({
    logger: createLoggerOptions(env),
    // API слушает только loopback, снаружи — nginx: настоящий IP клиента приходит
    // в X-Forwarded-For. Без доверия прокси rate limit считал бы все запросы одним IP
    // (адресом nginx), а настоящий адрес клиента терялся бы в логах.
    trustProxy: true,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  registerErrorHandler(app);

  const tokenDelivery = createTokenDeliveryRegistry();
  const emailTemplates: EmailTemplateRegistry = {
    [MAGIC_LINK_TYPE]: createMagicLinkTemplate({
      appUrl: env.APP_URL,
      fromName: env.SMTP_FROM_NAME,
      delivery: tokenDelivery,
    }),
    [BOOKING_CONFIRMATION_TYPE]: createBookingConfirmationTemplate({
      timezone: env.SALON_TIMEZONE,
      fromName: env.SMTP_FROM_NAME,
      fromEmail: env.SMTP_FROM_EMAIL,
    }),
    [BOOKING_CANCELLATION_TYPE]: createBookingCancellationTemplate({
      timezone: env.SALON_TIMEZONE,
      fromName: env.SMTP_FROM_NAME,
      fromEmail: env.SMTP_FROM_EMAIL,
    }),
  };

  await app.register(dbPlugin, { databaseUrl: env.DATABASE_URL, client: options.db });
  // Аутентификация после БД: плагину нужен `app.db` для резолва сессии из cookie.
  await app.register(authPlugin, {
    secureCookies: env.NODE_ENV === 'production',
    // CSRF-allowlist: сам сайт и источники, которым разрешены запросы к API.
    allowedOrigins: createOriginAllowList([env.APP_URL, ...env.CORS_ORIGINS.split(',')]),
  });
  await app.register(emailPlugin, {
    enabled: env.emailEnabled,
    templates: emailTemplates,
    // Хранилище и транспорт создаются только при включённой почте.
    createStore: () => createPrismaOutboxStore(app.db),
    createTransport: () =>
      createSmtpTransport({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        secure: env.SMTP_SECURE,
        user: env.SMTP_USER,
        password: env.SMTP_PASSWORD,
        fromEmail: env.SMTP_FROM_EMAIL,
        fromName: env.SMTP_FROM_NAME,
      }),
  });
  // `global: false`: лимиты задаются per-route в конфиге маршрута (см. auth.routes.ts).
  // Регистрация обязана стоять **до** маршрутов: onRoute-хук плагина навешивает лимитный хук
  // только на маршруты, зарегистрированные после него, — иначе `config.rateLimit` у уже
  // добавленного маршрута молча игнорируется (так было с `POST /bookings`, #106).
  // С `global: false` маршруты без своего `config.rateLimit` не затрагиваются.
  await app.register(rateLimit, { global: false });
  // Загрузка файлов (фото мастеров, #315): лимит размера — общий на файл, поля не читаем.
  // `files: 1` и `fields: 0`: маршруты фото принимают ровно один файл и ни одного поля;
  // всё прочее отклонится на уровне разбора multipart, не доходя до обработчика.
  await app.register(multipart, {
    limits: { files: 1, fields: 0, fileSize: env.MASTER_PHOTO_MAX_BYTES },
  });
  // Раздача загруженных файлов статикой: снаружи — `/api/media/*`, внутри API — `/media/*`.
  //
  // Почему префикс без `/api`: nginx проксирует `/api/` со слэшем на конце
  // (`proxy_pass http://hair_lab_api/;`), а это **отрезает** `/api/` от пути. Остальные
  // маршруты API живут в корне именно поэтому (`/masters`, `/health`, а не `/api/masters`),
  // и статика обязана следовать тому же правилу — иначе файл есть, а раздача отвечает 404
  // (так было до правки: том полон, а `GET /api/media/...` — 404). Прод и preprod используют
  // ту же схему среза, так что добавка `/api` сломала бы все три контура одинаково.
  //
  // `immutable` — потому что URL несёт версию (`?v=<hash>`, #315): при замене фото меняется
  // URL, и старый ответ кэшируется вечно законно. Каталог создаём до регистрации:
  // `@fastify/static` требует существующий абсолютный `root`, а на свежем стенде тома ещё нет
  // (и в тестах каталога нет). Относительный `UPLOADS_DIR` разрешаем от рабочего каталога
  // процесса: локально — от `apps/api`, в контейнере путь абсолютный.
  const uploadsDir = resolve(env.UPLOADS_DIR);
  await mkdir(uploadsDir, { recursive: true });
  await app.register(fastifyStatic, {
    root: uploadsDir,
    prefix: MASTER_PHOTO_STATIC_PREFIX,
    index: false,
    cacheControl: true,
    maxAge: '30d',
    immutable: true,
    // Не отдаём скрытые/служебные файлы и не позволяем обход каталога.
    dotfiles: 'ignore',
  });
  await app.register(healthRoutes);
  await app.register(catalogRoutes);
  await app.register(bookingRoutes, { payments: bookingPayments });
  await app.register(accountBookingsRoutes);
  // Оплата: маршруты и свипер истёкших холдов — только при включённом режиме.
  if (paymentGateway !== null) {
    await app.register(paymentsPlugin, {
      gateway: paymentGateway,
      sweepIntervalMs: env.PAYMENT_SWEEP_INTERVAL_MS,
    });
  }
  await app.register(authRoutes, { delivery: tokenDelivery });
  // Вход сотрудника в админку: отдельная cookie (`hl_staff_session`) и свои сессии,
  // клиентская авторизация остаётся как есть.
  await app.register(staffAuthRoutes);
  // Админка записей: список дня и переходы статусов, все маршруты — только для сотрудника.
  await app.register(adminAppointmentsRoutes);
  // Обзор возвратов: чтение, обе роли админки (#298, матрица #252).
  await app.register(adminRefundsRoutes);
  // Фото мастеров: загрузка/замена/снятие — только `admin` (#315).
  await app.register(masterPhotosRoutes);

  return app;
}

export type AppServer = Awaited<ReturnType<typeof buildServer>>;

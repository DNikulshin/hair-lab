/**
 * Публичный API пакета контрактов.
 *
 * Правила (см. AGENTS.md и README.md пакета):
 * - источник истины — Zod-схемы, типы выводятся через `z.infer`;
 * - только чистый TypeScript и Zod: без `node:*`, DOM, React, Fastify;
 * - изменения только обратно совместимые.
 *
 * Приложения импортируют только `@hair-lab/contracts` (без глубоких путей).
 */
export * from './admin/admin-appointments.contract';
export * from './admin/admin-refunds.contract';
export * from './admin/master-photo.contract';
export * from './auth/auth.contract';
export * from './booking/booking.contract';
export * from './catalog/catalog.contract';
export * from './catalog/master-photo-sources';
export * from './common/errors';
export * from './common/ids';
export * from './common/money';
export * from './common/pagination';
export * from './common/phone';
export * from './common/time';
export * from './health/health.contract';
export * from './payments/payment.contract';
export * from './staff/staff.contract';

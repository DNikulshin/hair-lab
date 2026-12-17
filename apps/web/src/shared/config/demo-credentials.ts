/**
 * Демонстрационный доступ в админку (стенды).
 *
 * На стенде показываем креды сотрудника прямо над формой входа, чтобы заказчик и проверяющие
 * могли войти без переписки в мессенджере. Это **публичная** подсказка: значения приходят
 * runtime-переменными контейнера (`DEMO_STAFF_EMAIL`, `DEMO_STAFF_PASSWORD`), попадают
 * в разметку и в бандл.
 *
 * Секретом это быть не может и не должно: плашка появляется только на стендах, где учётка
 * заведомо демонстрационная. На проде `DEMO_STAFF_*` не заданы, поэтому подсказки нет —
 * тот же образ из GHCR, что и на preprod (ср. `deploy.ts`, issue #170).
 *
 * Два условия показа, оба обязательны:
 * 1. окружение — стенд (`DEPLOY_ENV` = `staging`|`preprod`); локальная разработка и прод
 *    подсказку не показывают;
 * 2. заданы обе переменные и почта похожа на почту: половина пары ввела бы в заблуждение.
 */

import { normalizeDeployEnv, type DeployEnv } from './deploy';

export type DemoCredentials = {
  /** Окружение стенда, на котором показывается подсказка. */
  env: DeployEnv;
  email: string;
  password: string;
};

/** Грубая проверка почты: подсказка не должна печатать заведомый мусор. */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Пароль короче минимального по контракту бессмысленен — вход по нему не пройдёт. */
const PASSWORD_MIN_LENGTH = 10;

/**
 * Демо-креды из окружения контейнера.
 * @param env окружение процесса (в тестах подменяется)
 * @returns креды для плашки или `null`, если это не стенд или пара неполная/некорректная
 */
export function readDemoCredentials(
  env: Record<string, string | undefined> = process.env,
): DemoCredentials | null {
  const deployEnv = normalizeDeployEnv(env.DEPLOY_ENV);
  if (deployEnv === null) return null;

  const email = env.DEMO_STAFF_EMAIL?.trim() ?? '';
  const password = env.DEMO_STAFF_PASSWORD ?? '';

  if (!EMAIL_PATTERN.test(email)) return null;
  if (password.length < PASSWORD_MIN_LENGTH) return null;

  return { env: deployEnv, email, password };
}

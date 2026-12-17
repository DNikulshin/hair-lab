#!/usr/bin/env node
/**
 * Определяет, какие Docker-образы нужно пересобирать для текущего изменения (issue #55).
 *
 * Запускается в job `changes` workflow CI и Release, пишет в `GITHUB_OUTPUT`:
 *   api=true|false, web=true|false, any=true|false, matrix={"include":[{component,dockerfile}]}
 *
 * Принцип — консервативный: собираем образ по умолчанию, пропускаем только пути, которые
 * заведомо не попадают в образ (доки, агентские артефакты, CI-обвязка). Неизвестный путь,
 * ошибка диффа, отсутствие базы (тег, force-push, workflow_dispatch) — собираем всё.
 * Иначе пропущенный путь означал бы тихо задеплоенный старый образ.
 *
 * Локальный запуск: `node scripts/changed-components.mjs` без GITHUB_* — печатает классификацию
 * для всего репозитория (обе сборки), ничего не пишет в выходные файлы.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';

/**
 * Deploy-runners: скрипты, которые хост тянет из `origin/main` **при запуске деплоя**
 * (`deploy/staging/ssh-deploy.sh` → `git show origin/main:scripts/deploy-staging.sh`, issue #128).
 * В образы они не копируются, но их правка меняет сам деплой, поэтому её нельзя глушить
 * «docs-only»-пропуском (`/^scripts\//` в IGNORED): иначе изменение адреса стенда или логики
 * раскатки не применяется, пока кто-нибудь не тронет `apps/**` (issue #312). Классифицируем
 * консервативно как «собирать всё»: обоих контуров это касается по-разному, а `any=true`
 * запускает и job деплоя стенда, и job деплоя прода.
 */
const DEPLOY_RUNNERS = [/^scripts\/deploy-[^/]+\.sh$/];

/**
 * Пути, которые не влияют ни на один образ. `deploy/` здесь намеренно (#127): nginx-конфиги,
 * install-документы и `ssh-deploy.sh` в образы не копируются, иначе правка `deploy/**` собирала
 * бы оба образа и перезапускала staging без изменений в коде. Скрипт на хосте обновляет сам себя
 * при следующем деплое (сверка с `origin/main:deploy/staging/ssh-deploy.sh`, issue #141),
 * поэтому пропуск деплоя из-за `any=false` его не «замораживает».
 * NB: `scripts/deploy-*.sh` — исключение из `scripts/**`, см. DEPLOY_RUNNERS (issue #312).
 */
const IGNORED = [
  /^docs\//,
  /^\.pi\//,
  /^\.github\//,
  /^\.githooks\//,
  /^deploy\//,
  /^scripts\//,
  /^[^/]+\.md$/,
  /^LICENSE/,
];

/** Общие зависимости обоих образов: контракты, тулинг, манифесты воркспейса. */
const SHARED = [
  /^packages\/contracts\//,
  /^tooling\//,
  /^pnpm-lock\.yaml$/,
  /^package\.json$/,
  /^pnpm-workspace\.yaml$/,
  /^tsconfig[^/]*\.json$/,
  /^turbo\.json$/,
  /^\.npmrc$/,
  /^\.dockerignore$/,
];

const API = [/^apps\/api\//];
const WEB = [/^apps\/web\//];

/**
 * Классифицирует список изменённых путей.
 * @param {string[]} files
 * @returns {{ api: boolean, web: boolean }}
 */
export function classify(files) {
  let api = false;
  let web = false;

  for (const file of files) {
    // Deploy-runners проверяем до IGNORED: правка деплой-скрипта должна запускать деплой (#312).
    if (DEPLOY_RUNNERS.some((pattern) => pattern.test(file))) {
      api = true;
      web = true;
      continue;
    }
    if (IGNORED.some((pattern) => pattern.test(file))) continue;
    if (SHARED.some((pattern) => pattern.test(file))) {
      api = true;
      web = true;
      continue;
    }
    const touchesApi = API.some((pattern) => pattern.test(file));
    const touchesWeb = WEB.some((pattern) => pattern.test(file));
    if (!touchesApi && !touchesWeb) {
      // Незнакомый путь: пересобираем оба образа — лучше лишняя сборка, чем устаревший деплой.
      api = true;
      web = true;
      continue;
    }
    if (touchesApi) api = true;
    if (touchesWeb) web = true;
  }

  return { api, web };
}

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim();
}

/** Пустая база (тег, первый push, force-push) — нельзя вычислить дифф. */
function isEmptyRevision(sha) {
  return sha === '' || /^0+$/.test(sha);
}

/**
 * Полезная нагрузка события из `GITHUB_EVENT_PATH`.
 * Именно там лежат `before`/`after` и данные PR: отдельных переменных окружения
 * для `github.event.before` и `github.event.pull_request` GitHub не предоставляет.
 * @returns {any} null — файла нет или он нечитаем
 */
function readEventPayload() {
  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (eventPath === undefined || eventPath === '') return null;
  try {
    return JSON.parse(readFileSync(eventPath, 'utf8'));
  } catch {
    return null;
  }
}

/** @returns {{ base: string, head: string } | null} null — дифф вычислить нельзя */
function resolveRange(payload) {
  const eventName = process.env.GITHUB_EVENT_NAME ?? '';

  if (eventName === 'pull_request' || eventName === 'pull_request_target') {
    const baseRef = payload?.pull_request?.base?.ref ?? process.env.GITHUB_BASE_REF ?? '';
    if (baseRef === '') return null;
    try {
      // fetch-depth: 0 в job'е даёт полную историю, но ref базовой ветки может отсутствовать.
      git([
        'fetch',
        '--no-tags',
        '--quiet',
        'origin',
        `+refs/heads/${baseRef}:refs/remotes/origin/${baseRef}`,
      ]);
    } catch {
      return null;
    }
    // HEAD в pull_request — merge-коммит базы и PR; дифф от базы даёт изменения PR.
    return { base: `origin/${baseRef}`, head: 'HEAD' };
  }

  if (eventName === 'push') {
    // Тег всегда собирает оба образа: релиз не должен зависеть от диффа.
    if (process.env.GITHUB_REF_TYPE === 'tag') return null;
    const before = payload?.before ?? process.env.GITHUB_EVENT_BEFORE ?? '';
    const head = payload?.after ?? process.env.GITHUB_SHA ?? 'HEAD';
    if (isEmptyRevision(before)) return null;
    return { base: before, head };
  }

  return null;
}

function main() {
  const range = resolveRange(readEventPayload());
  let files = null;

  if (range !== null) {
    try {
      files = git(['diff', '--name-only', '--no-renames', range.base, range.head])
        .split('\n')
        .filter((file) => file.length > 0);
    } catch (error) {
      console.warn(
        `changed-components: дифф ${range.base}..${range.head} не получен — собираем всё`,
      );
      console.warn(error instanceof Error ? error.message.split('\n')[0] : String(error));
    }
  }

  const result = files === null ? { api: true, web: true } : classify(files);

  if (files !== null) {
    console.log(`changed-components: изменено файлов ${files.length}`);
    for (const file of files) console.log(`  ${file}`);
    console.log(`changed-components: api=${result.api} web=${result.web}`);
  } else {
    console.log('changed-components: база для диффа недоступна — api=true web=true');
  }

  const include = [];
  if (result.api) include.push({ component: 'api', dockerfile: 'apps/api/Dockerfile' });
  if (result.web) include.push({ component: 'web', dockerfile: 'apps/web/Dockerfile' });

  const outputs = {
    api: String(result.api),
    web: String(result.web),
    any: String(result.api || result.web),
    matrix: JSON.stringify({ include }),
  };

  const outputFile = process.env.GITHUB_OUTPUT;
  if (outputFile === undefined) {
    console.log(`changed-components: ${JSON.stringify(outputs)}`);
    return;
  }

  for (const [key, value] of Object.entries(outputs)) {
    appendFileSync(outputFile, `${key}=${value}\n`, 'utf8');
  }
}

// Импорт для тестов не должен запускать CLI.
if (process.argv[1] !== undefined && process.argv[1].endsWith('changed-components.mjs')) main();

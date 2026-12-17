# syntax=docker/dockerfile:1

# Образ API: сборка контрактов и API, затем перенос только production-зависимостей.
#
# Слои разделены намеренно: `deps` копирует только манифесты воркспейса, поэтому слой
# `pnpm install` переиспользуется, пока не изменились lockfile или package.json пакетов.
# Правка исходников в `deps` не попадает и установку не инвалидирует.
FROM node:26-alpine AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
# В Node 25+ Corepack больше не входит в дистрибутив, поэтому pnpm ставим через npm.
# Версия должна совпадать с `packageManager` в корневом package.json.
RUN npm install -g pnpm@9.15.0
WORKDIR /repo

FROM base AS deps
# Все воркспейс-пакеты из pnpm-workspace.yaml: без их манифестов `--frozen-lockfile` не пройдёт.
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/contracts/package.json packages/contracts/
COPY tooling/eslint/package.json tooling/eslint/
COPY tooling/prettier/package.json tooling/prettier/
COPY tooling/tsconfig/package.json tooling/tsconfig/
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile

FROM deps AS build
# Исходники только того, что нужно api: общий тулинг, контракты и сам пакет.
COPY tooling tooling
COPY packages/contracts packages/contracts
COPY apps/api apps/api
RUN pnpm --filter @hair-lab/contracts build \
 && pnpm --filter @hair-lab/api db:generate \
 && pnpm --filter @hair-lab/api build \
 && pnpm --filter @hair-lab/api deploy --prod /out

# Стадия миграций: отдельный образ из того же коммита, что и api.
# В `runner` нет ни prisma CLI (это devDependency), ни `prisma/`, ни `prisma.config.ts`, поэтому
# `prisma migrate deploy` оттуда выполнить нельзя — конфиг и миграции копируются здесь.
# Образ миграций — короткоживущий job (`docker compose run --rm migrations`), а не сервис;
# один sha-тег у api и миграций гарантирует, что версия схемы совпадает с версией кода.
#
# Стадия НЕ наследует `deps` намеренно: там `pnpm install` без фильтра тянет devDependencies
# всего воркспейса (web, tooling), а образу миграций нужен только prisma CLI + `prisma/` + конфиг.
# Наследование `deps` давало образ ~1.72 ГБ. Здесь манифесты копируются только те, без которых
# не обойтись: pnpm резолвит workspace по `pnpm-workspace.yaml`, поэтому манифест contracts нужен
# (api зависит от него), а их исходники и сборка — нет: prisma CLI читает только схему и миграции.
# Безопасно, потому что prisma — devDependency `@hair-lab/api` и попадает в фильтр установки.
FROM base AS migrations
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/api/package.json apps/api/
COPY packages/contracts/package.json packages/contracts/
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter @hair-lab/api --filter @hair-lab/contracts
COPY apps/api/prisma.config.ts apps/api/
COPY apps/api/prisma apps/api/prisma
# Сид администратора из `ADMIN_STAFF_*` (стенды): `pg` и argon2 уже стоят, доступ к БД есть.
# Едет вместе с миграциями, чтобы запускаться тем же sha и до старта api (issue #315, PR2).
COPY apps/api/scripts/seed-staff.mjs apps/api/scripts/
USER node
CMD ["pnpm", "--filter", "@hair-lab/api", "db:migrate:deploy"]

FROM node:26-alpine AS runner
ENV NODE_ENV=production
ENV API_HOST=0.0.0.0
WORKDIR /app
# `pnpm deploy` уже содержит dist и только production-зависимости (включая musl-префиксы sharp).
COPY --from=build /out ./
# Каталог загруженных файлов (фото мастеров, #315). Создаём его в образе с владельцем `node`
# ДО монтирования тома: docker копирует права пустого каталога образа в свежий named volume,
# иначе том принадлежал бы root, а контейнер (USER node) не смог бы писать.
RUN mkdir -p /app/uploads && chown -R node:node /app/uploads
USER node
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${API_PORT:-3001}/health" >/dev/null || exit 1
CMD ["node", "dist/main.js"]

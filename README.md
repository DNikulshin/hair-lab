<div align="center">

# Каскад — салон красоты

**Сайт и PWA салона: каталог услуг, мастера, онлайн-запись, кабинет клиента.**

Тёмная премиум-тема, беж и карамель, засечный дисплей — премиальный современный образ
с акцентом на фотографиях и атмосфере салона.

[**Посмотреть макет**](https://preview.dnikulshin.ru/preview/kaskad-photo/) ·
[Возможности](#возможности) · [Стек](#технологии) · [Запуск](#быстрый-старт) · [Лицензия](#лицензия)

[![License: MIT](https://img.shields.io/badge/License-MIT-e3c79e.svg)](./LICENSE)

</div>

![Главная страница салона «Каскад»](./docs/showcase/site-desktop.webp)

<div align="center">
  <img src="./docs/showcase/site-mobile.webp" width="300" alt="Главная на телефоне" />
</div>

---

## Возможности

|                       |                                                                                          |
| --------------------- | ---------------------------------------------------------------------------------------- |
| **Каталог и прайс**   | Услуги по категориям с ценами, длительностью и материалами                               |
| **Онлайн-запись**     | Выбор услуги, мастера и свободного времени; сетка слотов на 30 дней                      |
| **Кабинет клиента**   | Свои записи, отмена с переносом дедлайна, вход по паролю и по одноразовой ссылке         |
| **Оплата**            | ЮKassa: холд, вебхук, автовозврат при отмене                                             |
| **Письма**            | Подтверждение записи, отмена, ссылка для входа — через transactional outbox              |
| **PWA**               | Установка на телефон, офлайн-страница, корректная работа service worker                  |
| **Тема из окружения** | Бренд, город, адрес, телефон и палитра — через `NEXT_PUBLIC_SITE_*`, один образ на бренд |

## Мастера

Команда салона — стрижки, окрашивание, детские стрижки. Это те же кадры, что сид
кладёт на стенд (`docs/showcase/`, сид `seed:kaskad`): витрина README и рабочий сайт
показывают одно и то же.

<div align="center">
  <img src="./docs/showcase/master-artem.webp" width="180" alt="Артём Соколов" />
  <img src="./docs/showcase/master-dmitry.webp" width="180" alt="Дмитрий Ковалёв" />
  <img src="./docs/showcase/master-ekaterina.webp" width="180" alt="Екатерина Лаврова" />
  <img src="./docs/showcase/master-olga.webp" width="180" alt="Ольга Мартынова" />
</div>

## Наши работы

<div align="center">
  <img src="./docs/showcase/work-m-fade.webp" width="230" alt="Мужской fade" />
  <img src="./docs/showcase/work-w-airtouch.webp" width="230" alt="AirTouch" />
  <img src="./docs/showcase/work-k-boy.webp" width="230" alt="Детская стрижка" />
</div>

> **Изображения на витрине сгенерированы ИИ** и приведены как визуализация темы оформления.
> Это не фотографии реальных сотрудников или клиентов салона.

---

## Технологии

- **pnpm workspaces + Turborepo**, единый тулинг (`tooling/*`)
- `packages/contracts` — Zod-схемы публичного API (каталог, слоты и записи, аккаунт, оплата),
  собираются в ESM + d.ts и общие для web и будущих клиентов
- `apps/api` — Fastify 5, слои `app → features → shared`: каталог услуг и мастеров, слоты
  и создание записи, кабинет клиента, вход по паролю и по одноразовой ссылке, оплата ЮKassa
  (холд, вебхук, свипер), почта через transactional outbox, `GET /health`, единый формат ошибок
- PostgreSQL + Prisma, схема меняется только миграциями (`apps/api/prisma/migrations`)
- `apps/web` — Next.js App Router (PWA, Tailwind v4): каталог и мастера, визард записи, кабинет,
  вход и регистрация, экран оплаты, офлайн-страница; бренд из окружения (`NEXT_PUBLIC_SITE_*`)
- проверка границ слоёв и пакетов — `pnpm check:arch`
- Docker-образы `api`/`web` (+ образ миграций), CI → GHCR → preprod/staging
  ([docs/deploy.md](./docs/deploy.md))

Правила проекта, архитектура и команды — в [AGENTS.md](./AGENTS.md) (единый источник).
Окружение и решения — в [docs/](./docs).

## Быстрый старт

```bash
cp .env.example .env          # локальное окружение (в git не попадает)
pnpm install
pnpm --filter @hair-lab/contracts build
pnpm dev                      # web :3000, api :3001
```

Подробности: [docs/environment.md](./docs/environment.md), деплой — [docs/deploy.md](./docs/deploy.md),
процесс (ветки, issues, Kanban) — [docs/workflow.md](./docs/workflow.md), интеграции —
[docs/integrations.md](./docs/integrations.md), выбор почтового провайдера —
[docs/email-providers.md](./docs/email-providers.md).

## Структура

```
apps/
  api/                    Fastify: app/ (композиция) → features/ → services/ → shared/
    src/app/              main.ts (запуск), build-server.ts (сборка сервера)
    src/features/         фичи как инкапсулированные Fastify-плагины
    src/shared/           конфиг, логи, обработка ошибок (infrastructure)
  web/                    Next.js: app/ (роутинг) → features/ → services/ → shared/
packages/
  contracts/              Zod-схемы и типы API — источник истины для всех клиентов
tooling/
  tsconfig/ eslint/ prettier/
scripts/
  check-arch.mjs          проверка границ (BLOCKER при нарушении)
docs/
  adr/                    архитектурные решения
  showcase/               изображения для витрины README
docker-compose.yml        локальная БД
docker-compose.prod.yml   рантайм на VPS (образы из GHCR)
deploy/nginx/             конфиг reverse proxy на хосте
scripts/gh-setup.sh       метки, вехи, бэклог, правила ветки main
.pi/
  agents/                 субагенты цикла: plan, code, review
  prompts/cycle.md        команда /cycle: план → код → ревью → PR
  settings.json           модели по умолчанию и лимиты субагентов
```

## Лицензия

Код распространяется по [MIT](./LICENSE) — © 2026 Dmitriy Nikulshin.
Можно читать, форкать и переиспользовать с указанием авторства и без гарантий.

Исключение — **изображения**: фото в `docs/showcase/` и `apps/web/public/works/`
сгенерированы ИИ и не являются фотографиями реальных сотрудников или клиентов салона.
Они показывают тему оформления; условия их использования определяются лицензией
сервиса генерации, а не MIT на код.

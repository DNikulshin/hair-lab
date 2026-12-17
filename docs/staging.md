# Staging: `hair-lab.dnikulshin.ru`

Учебный (staging) контур салона: отдельный стек на ноутбуке разработки, со своей БД,
своими портами и своим `.env`. Публичный адрес — **`https://hair-lab.dnikulshin.ru`** (443, без порта):
запросы приходят на VPS, где nginx терминирует TLS (wildcard `*.dnikulshin.ru`,
`/etc/ssl/dnikulshin/{fullchain.pem,key.pem}`) и проксирует их через обратный SSH-туннель
(127.0.0.1:8080) на ноутбук, где живёт стек. CD идёт по SSH на VPS (порт `STAGING_SSH_PORT`, ключ
ограничен принудительной командой, issue #130).

Общий контекст развёртывания — `docs/deploy.md` (образы, GHCR, compose, миграции).

## Что где лежит

| Что            | Где                                                                                                                                |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Каталог стека  | `/home/deployer/hair-lab-staging` (пользователь `deployer`: compose-файл, `.env` с правами `600`, скрипт деплоя)                   |
| Деплой-клон    | `/home/deployer/hair-lab-deploy` — отдельный от рабочего клона агента, CD переключает коммиты только в нём                         |
| CD             | workflow `staging.yml`: merge в `main` → сборка на хосте → миграции → `up -d` → healthcheck                                        |
| Compose-проект | `-p hair-lab-staging` (том `hair-lab-staging_db-data`, контейнеры `hair-lab-staging-*`)                                            |
| Порты          | `127.0.0.1:3010` (web), `127.0.0.1:3011` (api); 3000/3001 — локальный `pnpm dev`                                                   |
| nginx          | `/etc/nginx/sites-available/hair-lab-staging` из `deploy/nginx/hair-lab.staging.dnikulshin.ru.conf`                                |
| Образы         | собираются локально на хосте из задеплоенного коммита: `hair-lab-api:local`, `hair-lab-api-migrations:local`, `hair-lab-web:local` |
| БД             | сервис `db` (postgres:17-alpine), наружу не публикуется; миграции — сервис `migrations`                                            |

Почему не `/opt`: snap-версия Docker не видит `/opt` — `docker compose` из этого каталога падает
с `compose file "/var/lib/snapd/void/…" is invalid`. Из `/root` и `/home` работает.

Адрес стенда — **443 без порта** (issue #310): запись DNS ведёт на VPS, nginx проксирует трафик на
ноутбук через тоннель. Порт `:8443` был нужен, пока стенд стоял за домашним NAT с пробросом
8443 → 443; после переезда доменов на VPS он убран из дефолтов (`scripts/deploy-staging.sh`) и из
этой документации. Значение попадает в web на сборке (`NEXT_PUBLIC_*`), поэтому после смены адреса
стенд нужно пересобрать — иначе в бандле останется старый адрес.

Прод слушает 443 и порт в адресах не пишет — это проверяет `pnpm check:prod-urls` в `release.yml`
(`docs/deploy.md`, «Порты: прод — только 443», issue #142).

Почему не `/root` (как было до #125): CD идёт по SSH под пользователем `deployer`, а у него нет
и не должно быть доступа к `/root` и к домашнему каталогу агента (`/home/dev/.pi` — ключи
провайдеров, `.env` проекта).

Почему отдельный проект: имя `hair-lab` из `name:` в compose-файле занято более ранней попыткой,
её том `hair-lab_db-data` инициализирован другим паролем (`prisma migrate deploy` падал с
`P1000: Authentication failed`). `-p hair-lab-staging` даёт свой том и свои контейнеры.

## Обновление: CD после merge

Стенд обновляется автоматически: merge в `main` → workflow **Staging** (`.github/workflows/staging.yml`)
→ `scripts/deploy-staging.sh` на хосте (его берёт из `origin/main` принудительная команда) →
сборка образов из деплой-клона → миграции → сид администратора из `.env` → `up -d`
→ healthcheck `/api/health` и `/`. Прогон виден в Actions (окружение `staging`), повтор и откат —
кнопкой _Run workflow_.

Что важно знать:

- **Сборка идёт на хосте, а не в CI**: адрес стенда вшивается в `NEXT_PUBLIC_*` на сборке web и
  отличается от прод-значений, поэтому образы staging в GHCR не публикуются.
- **Docs-only коммиты стенд не трогают**: job `deploy` пропускается по `scripts/changed-components.mjs`.
  Классификация считает дифф от `github.event.before`, поэтому job `changes` чекаутится с
  `fetch-depth: 0` — при глубине 1 этого объекта нет, и скрипт консервативно отвечает «собираем всё»
  (issue #295). В логе `changes` должно быть `api=false web=false` на docs-only push.
- **Один сетевой сбой не роняет деплой**: `ssh-keyscan` в «Подготовить SSH» повторяется до трёх
  раз с паузой 5 с — хост за домашним NAT изредка не отвечает с первого коннекта (issue #295).
- **Деплой берёт код из `/home/deployer/hair-lab-deploy`**, а не из рабочего клона агента: CD
  переключает коммиты только там. Незакоммиченные правки на стенд не попадают — сначала merge.
- **Compose-файл стека синхронизируется автоматически** (issue #173): `scripts/deploy-staging.sh`
  берёт `docker-compose.prod.yml` из деплой-клона на нужном коммите и накатывает в каталог стека,
  если файл отличается (старая версия остаётся рядом как `docker-compose.prod.yml.bak.<время>`,
  затем `docker compose config -q`). Поэтому правка compose в `main` доезжает деплоем, ручного
  `scp` на хост больше не нужно.
- **Ключ Actions не даёт шелла**: в `authorized_keys` он ограничен принудительной командой
  и опцией `restrict` — украденный ключ умеет только задеплоить коммит из `main`. У команды два
  режима: `deploy <ref>` (staging, сборка на хосте) и `deploy-image <ref>` (preprod, образы
  из GHCR — `docs/preprod.md`). По адресам (`from=`) не ограничиваем: GitHub отдаёт 8350 диапазонов,
  это 151 КБ в одной строке. Поэтому же `scp` этим ключом недоступен.
- **Wrapper обновляется сам** (issue #141): при запуске он сверяет себя с
  `origin/main:deploy/staging/ssh-deploy.sh`, при отличии ставит новую копию и перезапускается —
  иначе после изменения команд на хосте оставалась бы старая и деплой падал бы на «разрешена только
  команда …».
- **Коммит и время деплоя**: `/home/deployer/hair-lab-staging/.deployed-sha`.
- **Плашка стенда**: в левом верхнем углу страницы — `staging` и идущие часы (МСК). По умолчанию
  она свёрнута в одну строку, тап раскрывает короткий sha и время деплоя на 8 секунд, через
  5 секунд покоя плашка притухает. Её можно перетащить мышью или пальцем — позиция запоминается
  в браузере (issue #176). Значения — runtime-переменные `DEPLOY_ENV`, `DEPLOY_SHA`,
  `DEPLOY_AT` в `.env` стека (их пишет `scripts/deploy-staging.sh`), поэтому тот же образ
  на проде плашку не рисует. `DEPLOY_ENV=preprod` даёт ту же плашку с меткой preprod
  (`docs/preprod.md`).
- **Откат**: Actions → Staging → _Run workflow_, `ref` = sha предыдущего коммита из истории `main`.
- **Лог прогона на хосте**: `journalctl` не нужен, всё в Actions; при падении healthcheck в лог
  попадают последние 60 строк `docker compose logs api web`.

Разовая настройка (пользователь `deployer`, перенос стека из `/root`, SSH-ключ, секреты) —
`deploy/staging/install.md`.

Ручной деплой остаётся как аварийный путь и делает то же самое:

```bash
sudo -u deployer bash -c 'SSH_ORIGINAL_COMMAND="deploy main" /home/deployer/hair-lab-staging/ssh-deploy.sh'
```

`NEXT_BASE_PATH` не задаём (в отличие от локального запуска за прокси code-server).

## Диагностика CD (грабли, собранные при настройке)

Всё ниже проверено на этом стенде; при переносе схемы на прод не повторять.

**Логи Actions с этого хоста не скачиваются**: `results-receiver.actions.githubusercontent.com`
и `*.blob.core.windows.net` режутся сетью (`TLS handshake timeout`). Признак «упало» видно, а текст —
нет. Поэтому диагностика идёт с самого хоста:

```bash
# аутентификация проверяется локально (from= не используется):
ssh -i /home/dev/.ssh/hair-lab-staging-cd -p 22 deployer@127.0.0.1 'echo ping'
#   «отказано: разрешена только команда…» (код 64) → ключ работает, команда отвергнута
#   «Permission denied (publickey,password)»       → проблема в authorized_keys/правах

# боевой прогон, тот же, что делает Actions, — с полным выводом:
ssh -i /home/dev/.ssh/hair-lab-staging-cd -p 22 deployer@127.0.0.1 'deploy main'
```

Частые причины отказа (все встречались здесь):

| Симптом                                                     | Причина                                                                   | Лечение                                                                               |
| ----------------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `Permission denied (publickey,password)`, ключ в файле есть | в `command=` нет кавычек — sshd молча игнорирует строку                   | `command="<путь>"`, см. `install.md` шаг 4.4                                          |
| То же, файла нет / права шире `600`                         | `authorized_keys` не установлен или `strictmodes` отбрасывает             | `chown deployer`, `chmod 600`, `.ssh` 700, домашний 750                               |
| `Connection refused` с раннера                              | порт SSH недоступен с раннера                                             | правило на роутере/фаерволе + `STAGING_SSH_PORT` в переменных репозитория             |
| Сверка образов падает, в выводе нет `migrations`            | `migrations` в профиле, а `compose config --images` профили не показывает | так и задумано: guard сверяет `api`/`web`, образ миграций проверяется отдельно (#134) |
| `.deployed-sha` нет                                         | прогон только с `changes` (docs-only) — `deploy` пропущен                 | ожидаемо; правка `apps/**` деплоит                                                    |

## Демо-данные

`scripts/seed-staging.sql` — идемпотентный сид (3 категории, 4 услуги, 2 мастера, расписание пн–сб
10:00–20:00, только вымышленные данные):

```bash
sudo -u deployer bash -c 'cd /home/deployer/hair-lab-staging && docker compose -p hair-lab-staging -f docker-compose.prod.yml exec -T db psql -U hair_lab -d hair_lab' < scripts/seed-staging.sql
```

## Администратор и демо-доступ

Учётная запись администратора на стенде заводится из `.env` стека — руками её создавать не надо.
Сид идемпотентен и запускается деплоем после миграций (шаг «сид администратора»
в `scripts/deploy-staging.sh`): при первом деплое создаёт запись, дальше обновляет пароль и роль.

Пары переменных две, и они не пересекаются:

| Переменные                                   | Кто читает                   | Зачем                                         |
| -------------------------------------------- | ---------------------------- | --------------------------------------------- |
| `ADMIN_STAFF_EMAIL` / `ADMIN_STAFF_PASSWORD` | сид (контейнер `migrations`) | создаёт/обновляет учётку `admin` в БД         |
| `DEMO_STAFF_EMAIL` / `DEMO_STAFF_PASSWORD`   | `web` (плашка на `/admin`)   | показывает креды проверяющим над формой входа |

Почему две пары, а не одна: пароль сида попадает в контейнер `migrations`, а демонстрационный —
в разметку страницы и в бандл `web`. Держать боевой пароль там, где он печатается в HTML, нельзя;
совпадение значений на стенде достигается тем, что в `.env` пишут одну и ту же пару.

Обе переменные `DEMO_*` обязательны, и плашка появляется только при `DEPLOY_ENV` стенда
(`staging`|`preprod`). На проде `DEMO_*` не заданы — подсказки нет, тот же образ ничего не рисует.
Ручной запуск сида:

```bash
sudo -u deployer bash -c 'cd /home/deployer/hair-lab-staging && docker compose -p hair-lab-staging -f docker-compose.prod.yml run --rm -T migrations pnpm --filter @hair-lab/api db:seed:staff'
```

### Разовая настройка одной командой

`scripts/setup-demo-admin.sh` делает всё сразу: вписывает обе пары в `.env` (идемпотентно),
подтягивает compose и сид из ветки с PR, собирает образы, прогоняет миграции и сид, поднимает
контейнеры и проверяет учётку в БД.

```bash
sudo bash scripts/setup-demo-admin.sh --dry-run   # показать план
sudo bash scripts/setup-demo-admin.sh             # выполнить
```

Значения переопределяются переменными окружения: `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `REF`
(ветка с PR), `STACK_DIR`, `DEPLOY_DIR`. Почта и пароль проверяются теми же правилами,
что в контрактах (пароль ≥ 10 символов), — иначе сид откажет уже после записи в `.env`.

Локально – тот же скрипт сида: `ADMIN_STAFF_EMAIL=… ADMIN_STAFF_PASSWORD=… DATABASE_URL=… pnpm seed:staff`.
Без обеих переменных он ничего не делает и выходит с кодом 0 — так вызов безопасно живёт в деплое
и на проде, где администратор заводится вручную (`pnpm create:staff`).

## Режимы и проверенное поведение (2026-11-14)

- `PAYMENTS_MODE=test` с ключами тестового магазина ЮKassa; адрес уведомлений в кабинете магазина —
  `https://hair-lab.dnikulshin.ru/api/payments/webhooks/yookassa`. Проверено живьём: запись →
  холд → оплата тестовой картой → реальный вебхук ЮKassa → запись `confirmed`, письмо клиенту.
- Почта — Gmail SMTP (app password). ⚠ Для прода это не подходит: письма содержат ПДн клиента и
  уходят в Google (трансграничная передача), что расходится с решением «свой ящик на домене» —
  см. `docs/decisions.md` и `docs/integrations.md`.
- При перезапуске api неотправленные письма «вход по ссылке» становятся `failed` с `invalid_payload`
  (сырой токен живёт только в памяти процесса) — пользователь запрашивает ссылку заново.

## Проверки после обновления

```bash
curl -sS https://hair-lab.dnikulshin.ru/api/health
curl -sSI https://hair-lab.dnikulshin.ru/ | head -20      # 200, заголовки безопасности, noindex
curl -sS https://hair-lab.dnikulshin.ru/api/services | head -c 200
```

Браузерные сценарии — `docs/qa-web.md` (каталог, запись, оплата, PWA/офлайн).

## Остановка

```bash
sudo -u deployer bash -c 'cd /home/deployer/hair-lab-staging && docker compose -p hair-lab-staging -f docker-compose.prod.yml down'
```

Том с БД сохраняется; `down -v` удалит данные стенда.

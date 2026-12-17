#!/usr/bin/env bash
# Разовая настройка демо-администратора на стенде (issue #315, часть 2/3).
#
# Зачем скрипт: `ADMIN_STAFF_*` и `DEMO_STAFF_*` — единственные значения, которые нельзя
# положить в git (пароль от админки). Их надо вписать в `.env` стека на хосте и применить.
# Скрипт делает это одной командой и идемпотентно: повторный запуск не задваивает ключи
# и не ломает права файла.
#
# Запуск (нужен root: файл `.env` принадлежит `deployer`, действия идут от его имени):
#
#   sudo bash scripts/setup-demo-admin.sh              # значения по умолчанию
#   sudo bash scripts/setup-demo-admin.sh --dry-run    # только показать, что будет сделано
#
# Значения по умолчанию переопределяются переменными окружения:
#   ADMIN_EMAIL (admin@hair-lab.local), ADMIN_PASSWORD (admin12345), REF (ветка с PR)
#
# Что делает:
#   1. вписывает пары в `.env` стека, не дублируя существующие ключи, сохраняя права 600;
#   2. подтягивает compose и сид из ветки PR в деплой-клон (иначе новых переменных
#      и самого `seed-staff.mjs` на стенде ещё нет);
#   3. прогоняет миграции и сид администратора;
#   4. поднимает контейнеры и проверяет, что учётка появилась в БД.
set -euo pipefail

# snap-docker живёт в /snap/bin, а у root в PATH его нет: без этого compose не найдётся.
export PATH="${PATH}:/snap/bin"
export LC_ALL=C

STACK_DIR="${STACK_DIR:-/home/deployer/hair-lab-staging}"
DEPLOY_DIR="${DEPLOY_DIR:-/home/deployer/hair-lab-deploy}"
PROJECT="${PROJECT:-hair-lab-staging}"
# Ветка, откуда берётся compose и сид. По умолчанию `main`: код части 2 уже влит PR #317.
REF="${REF:-main}"
ADMIN_EMAIL="${ADMIN_EMAIL:-admin@hair-lab.local}"
ADMIN_PASSWORD="${ADMIN_PASSWORD:-admin12345}"

DRY_RUN=0
[[ "${1:-}" == '--dry-run' ]] && DRY_RUN=1

COMPOSE=(docker compose -p "$PROJECT" -f "$STACK_DIR/docker-compose.prod.yml")

log() { printf '[%s] %s\n' "$(date -u +%FT%TZ)" "$*"; }
fail() {
  log "ОШИБКА: $*" >&2
  exit 1
}

# Проверки до любых изменений: лучше упасть сразу, чем на середине.
[[ "$(id -u)" -eq 0 ]] || fail 'нужен root: запустите через sudo'
[[ -f "$STACK_DIR/.env" ]] || fail "нет $STACK_DIR/.env"
[[ -d "$DEPLOY_DIR/.git" ]] || fail "нет деплой-клона $DEPLOY_DIR"
id deployer >/dev/null 2>&1 || fail 'нет пользователя deployer'
command -v docker >/dev/null 2>&1 || fail 'docker не найден (PATH: /snap/bin?)'

# Пароль и почта проверяются теми же правилами, что в контрактах: иначе сид откажет уже
# после записи в `.env`, а вход не пройдёт из-за лимитов формы.
[[ ${#ADMIN_PASSWORD} -ge 10 && ${#ADMIN_PASSWORD} -le 128 ]] ||
  fail "ADMIN_PASSWORD должен быть 10–128 символов (сейчас ${#ADMIN_PASSWORD})"
[[ "$ADMIN_EMAIL" =~ ^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$ ]] ||
  fail "ADMIN_EMAIL не похож на почту: «$ADMIN_EMAIL» (нужен вид name@domain)"

log "стенд: $STACK_DIR, ветка: $REF, администратор: $ADMIN_EMAIL"

# --- 1. Пары в .env ----------------------------------------------------------
# `grep -v` + дописывание: ключ не задваивается при повторе.
#
# Запись идёт через `sudo -u deployer tee`, а не через `> "$STACK_DIR/.env"`:
# перенаправление выполняет шелл, то есть root, и владелец файла стал бы root (SC2024).
write_env_pair() {
  local key="$1" value="$2" tmp
  tmp="$(mktemp)"
  # Читаем от root — прав хватает, и перенаправление пишет именно туда, куда надо.
  grep -v "^${key}=" "$STACK_DIR/.env" >"$tmp" || true
  printf '%s=%s\n' "$key" "$value" >>"$tmp"
  # `cat | sudo -u deployer tee`: перенаправление живёт в правой части конвейера,
  # поэтому владельцем файла остаётся deployer (SC2024).
  cat "$tmp" | sudo -u deployer tee "$STACK_DIR/.env" >/dev/null
  rm -f "$tmp"
}

if ((DRY_RUN)); then
  log "DRY-RUN: в .env были бы записаны ADMIN_STAFF_EMAIL/PASSWORD и DEMO_STAFF_EMAIL/PASSWORD"
else
  for pair in \
    "ADMIN_STAFF_EMAIL=$ADMIN_EMAIL" \
    "ADMIN_STAFF_PASSWORD=$ADMIN_PASSWORD" \
    "DEMO_STAFF_EMAIL=$ADMIN_EMAIL" \
    "DEMO_STAFF_PASSWORD=$ADMIN_PASSWORD"; do
    write_env_pair "${pair%%=*}" "${pair#*=}"
  done
  sudo -u deployer chmod 600 "$STACK_DIR/.env"
  log "пары записаны в .env"
fi

# --- 2. Compose и сид из ветки PR -------------------------------------------
# Без этого шага на стенде старый compose: переменные не доедут до контейнеров,
# а `seed-staff.mjs` в образе миграций отсутствует.
if ((DRY_RUN)); then
  log "DRY-RUN: в деплой-клоне был бы checkout origin/$REF"
else
  log "обновляю деплой-клон до origin/$REF"
  sudo -u deployer git -C "$DEPLOY_DIR" fetch --prune --force origin \
    '+refs/heads/*:refs/remotes/origin/*' >/dev/null
  sudo -u deployer git -C "$DEPLOY_DIR" rev-parse --verify --quiet "origin/$REF^{commit}" >/dev/null ||
    fail "в деплой-клоне нет origin/$REF"
  sudo -u deployer git -C "$DEPLOY_DIR" -c advice.detachedHead=false checkout \
    --force --detach "origin/$REF" >/dev/null
  sudo -u deployer git -C "$DEPLOY_DIR" clean -fdq

  # Compose в каталоге стека — копия, а не из git: без синхронизации новые переменные
  # (`ADMIN_STAFF_*` для migrations, `DEMO_STAFF_*` для web) до стенда не доедут.
  if sudo -u deployer git -C "$DEPLOY_DIR" show "origin/$REF:docker-compose.prod.yml" |
    cmp -s - "$STACK_DIR/docker-compose.prod.yml"; then
    log "compose стека уже актуален"
  else
    log "обновляю compose стека из origin/$REF"
    sudo -u deployer cp -a "$STACK_DIR/docker-compose.prod.yml" \
      "$STACK_DIR/docker-compose.prod.yml.bak.$(date -u +%Y%m%d-%H%M%S)"
    sudo -u deployer git -C "$DEPLOY_DIR" show "origin/$REF:docker-compose.prod.yml" |
      sudo -u deployer tee "$STACK_DIR/docker-compose.prod.yml" >/dev/null
  fi
  "${COMPOSE[@]}" config -q || fail 'compose стека невалиден'
fi

if ((DRY_RUN)); then
  log 'DRY-RUN: были бы собраны образы, прогнаны миграции, сид и up -d'
  log 'DRY-RUN завершён, изменений нет'
  exit 0
fi

# --- 3. Сборка образов -------------------------------------------------------
# Собираем локально из деплой-клона: адрес стенда вшивается в web на сборке (docs/staging.md).
log 'собираю api'
docker build -q -f "$DEPLOY_DIR/apps/api/Dockerfile" -t hair-lab-api:local "$DEPLOY_DIR" >/dev/null
log 'собираю образ миграций (в нём живёт сид)'
docker build -q -f "$DEPLOY_DIR/apps/api/Dockerfile" --target migrations \
  -t hair-lab-api-migrations:local "$DEPLOY_DIR" >/dev/null
log 'собираю web'
docker build -q -f "$DEPLOY_DIR/apps/web/Dockerfile" -t hair-lab-web:local \
  --build-arg NEXT_PUBLIC_SITE_NAME="${NEXT_PUBLIC_SITE_NAME:-Стриж Lab}" \
  --build-arg NEXT_PUBLIC_SITE_SHORT_NAME="${NEXT_PUBLIC_SITE_SHORT_NAME:-Стриж}" \
  --build-arg NEXT_PUBLIC_SITE_URL="${STAGING_PUBLIC_URL:-https://hair-lab.dnikulshin.ru}" \
  --build-arg NEXT_PUBLIC_API_URL="${STAGING_PUBLIC_URL:-https://hair-lab.dnikulshin.ru}/api" \
  --build-arg NEXT_PUBLIC_SITE_CITY="${NEXT_PUBLIC_SITE_CITY:-Москва}" \
  --build-arg NEXT_PUBLIC_SITE_TIMEZONE="${NEXT_PUBLIC_SITE_TIMEZONE:-Europe/Moscow}" \
  "$DEPLOY_DIR" >/dev/null

# --- 4. Миграции, сид, перезапуск -------------------------------------------
log 'миграции'
"${COMPOSE[@]}" run --rm -T migrations

log 'сид администратора'
"${COMPOSE[@]}" run --rm -T migrations pnpm --filter @hair-lab/api db:seed:staff

log 'перезапуск контейнеров'
"${COMPOSE[@]}" up -d --remove-orphans

# --- 5. Проверка -------------------------------------------------------------
log 'проверяю учётку в БД'
sudo -u deployer bash -c "cd '$STACK_DIR' && docker compose -p '$PROJECT' -f docker-compose.prod.yml exec -T db psql -U hair_lab -d hair_lab -c \"select email, role, is_active from staff where email = '$ADMIN_EMAIL';\"" ||
  fail 'не удалось проверить учётку'

printf '\n'
log 'готово'
printf '  адрес:   %s/admin\n' "${STAGING_PUBLIC_URL:-https://hair-lab.dnikulshin.ru}"
printf '  почта:   %s\n' "$ADMIN_EMAIL"
printf '  пароль:  %s\n' "$ADMIN_PASSWORD"
printf '  подсказка с этими кредами видна на /admin, /admin/refunds и /admin/masters\n'

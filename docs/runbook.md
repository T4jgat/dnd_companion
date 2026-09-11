# D&D Companion — runbook

## Запуск и диагностика

```bash
docker compose up -d --build
docker compose ps
docker compose logs app
curl --fail http://localhost:3000/health/live
curl --fail http://localhost:3000/health/ready
```

Контейнер `app` перед каждым стартом идемпотентно применяет миграции. `live` означает, что HTTP-процесс работает; `ready` дополнительно выполняет запрос к PostgreSQL и проверяет критичную колонку схемы.

Если bootstrap ещё не выполнен, одноразовый код выводится в `docker compose logs app`. До claim код воспроизводится после restart из ID секрета и `SESSION_SECRET`, при этом в PostgreSQL остаётся только SHA-256 hash. После claim новый код автоматически не выпускается.

## Восстановление доступа мастера без очистки данных

Если bootstrap-code уже использован, вход возможен из браузера с сохранённой GM-cookie. При её потере владелец Docker-хоста может выдать другой, **одноразовый** recovery-code для существующей кампании — данные, игроки и сессия не удаляются:

```bash
docker compose exec app node apps/server/dist/scripts/recover-gm.js
```

Команда работает автоматически, когда в БД ровно одна игровая сессия. При нескольких сессиях она напечатает их UUID; повторите команду с нужной:

```bash
docker compose exec app node apps/server/dist/scripts/recover-gm.js --session-id=<UUID>
```

На сайте выберите «Восстановить доступ мастера» и введите показанный 12-символьный код. Он выдаётся только в host terminal, хранится в БД лишь в виде hash, действует один раз и немедленно инвалидирует прежнюю GM-cookie. Операция фиксируется в журнале `GM_ACCESS_RECOVERED`.

## Конфигурация

Скопировать `.env.example` в `.env` и обязательно заменить `SESSION_SECRET`. Для HTTPS установить `COOKIE_SECURE=true`. Дополнительные публичные origin перечисляются через запятую в `ALLOWED_ORIGINS`; localhost и приватные LAN-адреса разрешены по умолчанию.

## Резервное копирование

Создать логический backup без остановки приложения:

```bash
docker compose exec -T postgres pg_dump -U dnd -d dnd_companion -Fc > dnd_companion.dump
```

Каталог загруженных файлов хранится в volume `media_data`; его нужно архивировать отдельно средствами хоста или Docker volume backup.

## Восстановление

Восстановление следует проводить в окно обслуживания после проверки копии:

```bash
docker compose stop app
docker compose exec -T postgres pg_restore -U dnd -d dnd_companion --clean --if-exists < dnd_companion.dump
docker compose start app
curl --fail http://localhost:3000/health/ready
```

`pg_restore --clean` удаляет объекты целевой БД, поэтому команда предназначена только для осознанного восстановления из проверенного backup.

## Типовые сбои

- `ready = 503`: проверить `docker compose logs postgres app`; приложение намеренно не переключается на volatile memory при заданном `DATABASE_URL`.
- Ошибка CORS: добавить точный origin в `ALLOWED_ORIGINS`; не использовать `*` вместе с cookies.
- `CSRF_VALIDATION_FAILED`: обновить страницу, чтобы browser получил актуальную пару `session_token`/`csrf_token`.
- `APPROVAL_PENDING`: мастер должен approve или reject запрос в игровой доске.
- Предмет уже использован: `409 ITEM_ALREADY_CONSUMED` является ожидаемой защитой от двойного клика/гонки.

## Проверка релиза

```bash
pnpm typecheck
pnpm test
pnpm build
docker compose config --quiet
```

Для чистого smoke-теста используйте отдельный Compose project/volume. Не удаляйте production volume `postgres_data` ради проверки.

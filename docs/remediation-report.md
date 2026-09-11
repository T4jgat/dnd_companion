# D&D Companion — отчёт об устранении дефектов

Дата: 11 сентября 2026 года.

## Итог

Все 43 записи `FIX-*` из [плана доработки](./remediation-plan.md) переведены в `DONE`. Код исправлен, основной Compose-стек пересобран и работает на `http://localhost:3000`; контейнеры `app` и `postgres` имеют статус `healthy`. Проверка выполнялась без удаления существующего основного PostgreSQL volume.

## Что исправлено

- Fresh Docker startup: исправлена колонка `display_name`, миграции выполняются entrypoint-ом, добавлены app healthcheck и реальная DB/schema readiness.
- Целостность: добавлены транзакции и session locks для bootstrap, действий, inventory, encounter и Undo; PostgreSQL CHECK/UNIQUE/FK/index constraints; условный atomic consume и уникальный `(session_id, client_command_id)`.
- Bootstrap: seed откатывается целиком при ошибке, активный код воспроизводится после restart без plaintext в БД, после claim новый код не выпускается.
- Recovery: добавлен host-only одноразовый код восстановления GM для сохранённой кампании; он выдаёт новую cookie, отзывает прежнюю и журналируется без очистки данных.
- GM Workshop: добавлены GM-only создание и редактирование персонажей, HP/КБ/уровня/заметок/характеристик и создание/редактирование шаблонов предметов; все изменения scoped к кампании и фиксируются в audit event.
- Авторизация: pending видит только свой approval status; GM/player HTTP и Socket.IO scoped к session/campaign; добавлен reject; закрыты чужой HP, чужой/non-equippable item и `MANUAL_ADJUSTMENT` для Player.
- Fog of War: `HIDDEN` NPC не является player-target; player state/events не содержат exact HP, master notes и join code; event endpoint отдаёт фильтрованные страницы с cursor.
- Browser security: raw credential удалён из response DTO и `localStorage`; используется HttpOnly cookie, double-submit CSRF, LAN/configured-origin allowlist и rate limit bootstrap/join.
- Игровая логика: UI отправляет `clientCommandId` для `USE_ITEM`; проверяются consumable/status/target; server-side modifier keys участвуют в total; Player действует только в `ACTIVE`; stack/maxStack и revoke/equip соблюдают инварианты.
- Real-time: Socket.IO присылает versioned envelope; клиент игнорирует stale update, обнаруживает version gap и перечитывает authoritative snapshot после reconnect.
- UX: equip/unequip и reject controls, mobile lower tabs/one-column layout, 44px touch targets, `:focus-visible`, `prefers-reduced-motion`.
- Uploads: raster-only PNG/JPEG/WEBP/GIF, лимит 2 МБ, MIME + magic-bytes validation, случайное имя, persistent volume.
- Dependencies: обновлены production-зависимости Drizzle ORM, Express, Multer и `qs`; production-аудит не находит известных уязвимостей.
- Release engineering: ESLint, strict typecheck, coverage thresholds, build, Docker/Chrome E2E и CI workflow; добавлены runbook и asset attribution policy.

## Результаты проверок

| Проверка | Результат |
| --- | --- |
| `pnpm lint` | PASS, 0 ошибок/предупреждений |
| `pnpm typecheck` | PASS для contracts/server/web |
| `pnpm test` | PASS, 26/26 Vitest tests |
| `pnpm test:coverage` | PASS, 26/26; statements/lines 72.91%, branches 61.80%, functions 90.90% |
| `pnpm build` | PASS; contracts + React/Vite + server |
| `pnpm audit --prod` | PASS; known vulnerabilities: 0 |
| `docker compose config --quiet` | PASS |
| Основной `docker compose up -d --build` + readiness | PASS; app/postgres healthy, `/health/ready` → 200 |
| Fresh PostgreSQL bootstrap/seed | PASS в изолированном validation stack |
| PostgreSQL migration constraints | PASS: HP, quantity/stack, command/stat uniqueness, participant FK |
| PostgreSQL idempotent retry | PASS: HP=7, version=3, ровно 1 action и 1 event |
| Docker restart persistence | PASS: HP, stateVersion, cookie/session и event сохранены |
| Playwright Chrome E2E | PASS, 1/1 сквозной сценарий |

Playwright-сценарий использовал отдельные GM desktop и Player mobile browser contexts: bootstrap, cookie-only auth, join/pending, approve, перевод сессии в ACTIVE, responsive tabs, игровая HP-мутация, restart app-контейнера, readiness, reload/reconnect и проверка сохранённого PostgreSQL state. Временные validation containers/network/volumes после каждого прогона удаляются; основной volume не затрагивается.

## Покрытые негативные сценарии

- cookie mutation без CSRF → `403 CSRF_VALIDATION_FAILED`;
- произвольный public Origin не получает CORS access;
- pending snapshot → `403 APPROVAL_PENDING`, status endpoint остаётся доступен;
- чужая session/campaign, character или item → `403` без мутации;
- Player manual adjustment, чужой HP и hidden target → `403`;
- нерасходуемый/неактивный/уже использованный item и stack overflow → стабильный 4xx/409 без отрицательного quantity;
- два одинаковых command ID → один state transition/event/version;
- недоступная repository readiness → `503`;
- поддельный PNG MIME без PNG signature → `415`.

## Эксплуатационное замечание по существующему volume

Основной volume уже содержал частичный bootstrap, созданный старой версией до транзакционного исправления. Миграция безопасно починила схему, но не удаляла и не переписывала эти пользовательские записи. Поэтому кодовый дефект устранён для всех новых claim, а очистка или восстановление именно старого неполного набора данных требует отдельного осознанного решения владельца. Для доказательства полноценного fresh flow использовался изолированный validation volume.

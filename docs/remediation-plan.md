# D&D Companion — план устранения дефектов

Дата аудита: 11 сентября 2026 года.

Статусы: `TODO` — не начато, `IN PROGRESS` — выполняется, `DONE` — исправлено и проверено, `BLOCKED` — требуется внешнее условие.

## Цель

Довести реализацию до проверяемого MVP-состояния, в котором чистая установка запускается одной Docker-командой, роли и Fog of War защищены сервером, игровые изменения атомарны и идемпотентны, а acceptance criteria подтверждаются тестами против PostgreSQL и Socket.IO, а не только memory-репозиторием.

## P0 — блокеры запуска и целостности

| ID | Статус | Дефект | Требование | Критерий готовности |
| --- | --- | --- | --- | --- |
| `FIX-001` | DONE | Миграция создаёт `displayname`, Drizzle ожидает `display_name` | P1, FR-SESSION-01 | Bootstrap проходит на пустой PostgreSQL |
| `FIX-002` | DONE | `docker compose up -d` не применяет миграции автоматически | P1, Docker | Entrypoint мигрирует БД до старта HTTP |
| `FIX-003` | DONE | `/health/ready` не проверяет БД и bootstrap-ready state | P1 | Readiness возвращает 503 при недоступной/несовместимой БД |
| `FIX-004` | DONE | Bootstrap выполняется частично и сжигает secret при ошибке | Security, P2 | Claim является одной транзакцией или компенсирует все записи |
| `FIX-005` | DONE | Bootstrap-code теряется до claim и перевыпускается после claim | Security, P2 | Restart сохраняет активный code; после claim новый code не создаётся |
| `FIX-006` | DONE | Нет обязательных DB constraints и уникальности command ID | NFR-DATA-01..04 | CHECK/UNIQUE constraints присутствуют и протестированы |
| `FIX-007` | DONE | State/action/event/version сохраняются разными транзакциями | NFR-DATA-02 | Каждая мутация и её audit фиксируются атомарно |

## P0 — авторизация и Fog of War

| ID | Статус | Дефект | Требование | Критерий готовности |
| --- | --- | --- | --- | --- |
| `FIX-010` | DONE | Player может наносить урон чужому персонажу | AC-03, D-02 | Target policy запрещает прямую модификацию чужого character |
| `FIX-011` | DONE | Player может выполнять `MANUAL_ADJUSTMENT` | FR-CHAR-04 | Action разрешён только GM |
| `FIX-012` | DONE | Player может экипировать чужой/неэкипируемый item | FR-ITEM-03/06 | Проверяются ownership, status и `equippable` |
| `FIX-013` | DONE | Player может воздействовать на `HIDDEN` NPC | Fog of War | Target должен присутствовать в допустимой player projection |
| `FIX-014` | DONE | Player event log раскрывает exact HP скрытого NPC | Fog of War, P6 | Public/owner/GM события строятся allowlist-проекцией |
| `FIX-015` | DONE | Pending participant получает полный snapshot | P2 | До approve доступен только собственный approval status |
| `FIX-016` | DONE | GM/member access не scoped по session/campaign | Security | Каждый endpoint и socket проверяют membership/scope |
| `FIX-017` | DONE | HTTP CORS отражает произвольный Origin; Socket.IO разрешает `*` | Security | Same-origin/LAN allowlist и origin validation |
| `FIX-018` | DONE | Нет CSRF-защиты и rate limit для bootstrap/join | Security | Cookie mutations требуют CSRF; bootstrap/join ограничены |
| `FIX-019` | DONE | Raw bearer token возвращается и хранится в `localStorage` | Security | Основная browser-auth использует HttpOnly cookie; token не попадает в DTO |

## P1 — игровые контракты и доменная логика

| ID | Статус | Дефект | Требование | Критерий готовности |
| --- | --- | --- | --- | --- |
| `FIX-020` | DONE | UI `USE_ITEM` не отправляет `clientCommandId` | FR-ITEM-03, AC-07 | Кнопка use проходит shared schema |
| `FIX-021` | DONE | `USE_ITEM` не проверяет consumable/status/target policy | FR-ITEM-03/04 | Невалидное использование даёт стабильный 4xx без мутации |
| `FIX-022` | DONE | `ATTACK` игнорирует server modifier keys | D-01, FR-DICE-03 | Modifier вычисляется по server-known stats |
| `FIX-023` | DONE | Player actions разрешены в `LOBBY` | Session lifecycle | Player mutations разрешены только в `ACTIVE` |
| `FIX-024` | DONE | Ошибки permission/session маппятся в общий 400 | API taxonomy | Используются 401/403/409/422 согласно плану |
| `FIX-025` | DONE | Нет полноценной проверки idempotent retry | NFR-DATA-03 | Одновременный duplicate command даёт один event/version |
| `FIX-026` | DONE | Undo не защищён session lock/транзакцией | AC-08 | Конкурентный Undo не повреждает более новое состояние |
| `FIX-027` | DONE | Encounter patch не валидирует visibility mode | FR-ENEMY-03 | PATCH использует shared Zod schema |
| `FIX-028` | DONE | Grant превышает max stack; non-stackable допускает quantity > 1 | Item invariants | Правила enforced service + DB |

## P1 — отсутствующие MVP API/UX

| ID | Статус | Дефект | Требование | Критерий готовности |
| --- | --- | --- | --- | --- |
| `FIX-030` | DONE | Нет reject participant | P2 | GM может отклонить pending request |
| `FIX-031` | DONE | Нет revoke/quantity item command | P4 | GM может изъять и изменить количество с audit |
| `FIX-032` | DONE | Equip state отсутствует в UI | FR-ITEM-06 | Owner видит equip/unequip control |
| `FIX-033` | DONE | Event Log не имеет role filtering/pagination | P6 | Cursor/limit и безопасная projection |
| `FIX-034` | DONE | Нет reconnect/version-gap state machine | NFR-RT-05/06 | Client refresh при reconnect/gap, игнорирует stale version |
| `FIX-035` | DONE | Socket отправляет full snapshots вместо versioned envelopes | NFR-RT-06 | Envelope содержит event/version/type/payload либо documented snapshot refresh |
| `FIX-036` | DONE | Нет mobile tabs/одноколоночной нижней зоны | UX-01/05 | Layout проверен на 375/768/1440 px |
| `FIX-037` | DONE | Нет reduced-motion/focus-visible/touch target правил | UX/accessibility | CSS gates и component tests присутствуют |
| `FIX-038` | DONE | Нет upload pipeline для raster icons | Security, P7 | MIME/magic bytes/size/random key и volume persistence |

## P2 — release engineering и документация

| ID | Статус | Дефект | Требование | Критерий готовности |
| --- | --- | --- | --- | --- |
| `FIX-040` | DONE | Acceptance tests маскируют AC-01/05/06/07/08 memory repo | P8 | PostgreSQL + Socket.IO + Docker restart suites |
| `FIX-041` | DONE | Нет Playwright/browser E2E | P8 | Multi-context GM/player suite добавлен |
| `FIX-042` | DONE | Нет app healthcheck в Compose | P1/P8 | Compose ждёт `/health/ready` |
| `FIX-043` | DONE | Нет CI/lint/coverage gates | P1/P8 | CI запускает typecheck, tests, build, migration smoke |
| `FIX-044` | DONE | Нет runbook/backup/restore/troubleshooting | P8 | `docs/runbook.md` проверен командами |
| `FIX-045` | DONE | Нет `ATTRIBUTIONS.md`/asset policy artifact | P7 | Attribution и asset registry добавлены |
| `FIX-046` | DONE | После claim нет безопасного восстановления GM-доступа без очистки кампании | Security, implementation master plan §bootstrap | Host-only recovery code выдаёт новую GM-cookie, отзывает старую и создаёт audit event |
| `FIX-047` | DONE | Нет GM CRUD для персонажей/характеристик и доступного редактора каталога предметов | FR-CHAR/FR-ITEM | GM Workshop создаёт/редактирует персонажей, stats и templates; Player получает 403 |

## Матрица обязательной повторной проверки

1. Чистая Docker-БД: migration → bootstrap → seed → readiness.
2. GM + два Player Socket.IO-клиента: live HP, grant item, reconnect snapshot.
3. Negative authorization: чужой character/item/session, hidden target, pending participant.
4. PostgreSQL concurrency: duplicate command, last-item consume, concurrent Undo.
5. Fog modes: `EXACT`, `BAR_ONLY`, `STATUS_ONLY`, `HIDDEN` во snapshot и events.
6. Docker restart: HP, inventory, events и bootstrap state сохраняются.
7. Frontend: build, contract tests, responsive/a11y static gates и browser E2E при доступном браузере.
8. Security: CORS, cookies, CSRF, rate limiting, upload validation, secret/log redaction.

## Definition of Done

- Все `FIX-*` имеют `DONE` либо явно обоснованный `BLOCKED`.
- `pnpm typecheck`, `pnpm test`, `pnpm build` проходят.
- Fresh `docker compose up -d --build` не требует ручной миграции.
- `AC-01..AC-08` подтверждены тестами соответствующего уровня.
- Итоговые результаты записаны в `docs/remediation-report.md`.

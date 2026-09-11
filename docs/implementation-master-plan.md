# D&D Companion — implementation master plan

_План реализации локального browser-based companion-приложения; базовая дата планирования — 10 сентября 2026 года_

---

## 📋 Краткое резюме

Этот документ переводит [продуктовые и технические требования](../requirements/dnd_companion_requirements.md), [исходный UI-макет](../requirements/S.pdf) и [визуальные референсы](../requirements/assets_examples/) в исполнимый план разработки. Цель MVP — дать мастеру и игрокам единое, сохраняемое и синхронное состояние партии, не превращая приложение в виртуальный игровой стол.

### Навигация

- [Краткое резюме](#-краткое-резюме)
- [Scope, решения и границы MVP](#-scope-принятые-решения-и-границы-mvp)
- [Роли, права и видимость](#-роли-права-и-видимость)
- [Целевая архитектура](#-целевая-архитектура)
- [Модель данных и консистентность](#-модель-данных-и-консистентность)
- [API, команды и real-time](#-api-команды-и-real-time-протокол)
- [UX и экраны](#-ux-и-экраны)
- [План поставки](#-план-поставки-и-декомпозиция)
- [Тестирование и выпуск](#-стратегия-тестирования-и-критерии-выпуска)
- [Риски и трассировка](#-риски-трассировка-требований-и-следующие-этапы)

Ключевая стратегия реализации:

- построить **модульный монолит** на TypeScript с одним Node.js-процессом и PostgreSQL;
- передавать команды по HTTP, а подтверждённые изменения — через Socket.IO;
- считать сервер единственным источником истины, а клиентское состояние — восстанавливаемым кэшем;
- начать с вертикального среза `создание сессии → подключение игрока → изменение HP → live update → reconnect`;
- встраивать журнал и метаданные для Undo в каждую мутацию с первого рабочего среза;
- разделять выдаваемые клиентам представления на GM, owner и player projection до отправки по HTTP или WebSocket;
- выпускать MVP только после прохождения всех `AC-01..AC-08` и проверки восстановления после перезапуска Docker Compose.

План использует рекомендуемый требованиями стек и делает конкретный выбор там, где требования оставляют варианты: React + Vite для View, Express для HTTP/MVC, Socket.IO для real-time, Zod для общих контрактов и Drizzle ORM для PostgreSQL. Версии пакетов фиксируются lock-файлом во время `P1`, без привязки этого документа к быстро устаревающим номерам версий.

### Источники истины

| Источник | Назначение | Приоритет при конфликте |
| --- | --- | --- |
| [Требования](../requirements/dnd_companion_requirements.md) | Scope, роли, FR/NFR, acceptance criteria | Первый |
| [Макет S.pdf](../requirements/S.pdf) | Композиция основной игровой доски | Второй; не задаёт модель данных |
| [UI-референсы](../requirements/assets_examples/) | Палитра, настроение, формы карточек и stat panels | Второй; не являются готовыми production assets |
| Этот master plan | Архитектура, порядок и критерии поставки | Третий; обновляется при изменении требований |

> 📌 **Правило управления изменениями:** новое требование сначала получает ID, MVP/MVP+ статус, acceptance criterion и строку в матрице трассировки; только затем попадает в реализацию.

## 🎯 Scope, принятые решения и границы MVP

### Результат MVP

После установки мастер запускает `docker compose up -d`, открывает приложение в браузере, создаёт или продолжает кампанию и открывает игровую сессию. Игроки подключаются по LAN, вводят join code, получают назначенного персонажа и выполняют разрешённые действия. Любая подтверждённая команда атомарно изменяет PostgreSQL, попадает в журнал и после commit доставляется соответствующим клиентам. После reconnect или перезапуска контейнеров состояние восстанавливается.

### Граница поставки

| MVP | MVP+ после стабилизации | Явно не входит |
| --- | --- | --- |
| Campaign/session, lobby, join approval, `GM`/`PLAYER` | Initiative, раунды и очередь хода | Виртуальная карта и grid movement |
| Characters, динамические stats, HP/AC, ручная корректировка | Полная система эффектов и длительностей | 3D/виртуальные кубики |
| Физические броски, `ATTACK`, `DAMAGE`, `HEAL`, checks | Автоматические equipment bonuses | Полный движок D&D 5e и compendium |
| Item templates/instances, grant, consume, equip state | Drag & drop выдача предметов | Voice/video, matchmaking |
| Enemy/Boss templates и encounter instances | Boss phases и дополнительные ресурсы | Cloud hosting и сложная регистрация |
| `EXACT`, `BAR_ONLY`, `STATUS_ONLY`, `HIDDEN` для HP NPC | QR join, PWA, snapshots, export/import | Redis, Kafka и микросервисы |
| Real-time, reconnect snapshot, event log, last-action Undo | Rule presets и GM command palette | Player-to-player item transfer |
| Responsive GM/player UI и безопасная загрузка иконок | Расширенная временная шкала Undo | Автогенерация броска по умолчанию |

### Рабочие продуктовые решения

Эти решения снимают вопросы из раздела 31 требований. Они считаются baseline плана и должны быть подтверждены не позднее завершения `P0`; их изменение после `P2` потребует пересмотра контрактов или модели данных.

| ID | Решение baseline | Следствие для реализации |
| --- | --- | --- |
| `D-01` | Использовать `B-lite` | `ATTACK` проверяет d20 + серверный modifier против AC; `DAMAGE` и `HEAL` применяются отдельными действиями |
| `D-02` | Игрок выбирает только видимую разрешённую цель | Сервер повторно проверяет visibility, ownership и допустимость action/target |
| `D-03` | Запретить прямой transfer между игроками в MVP | Создание/выдача/изъятие остаются GM-only |
| `D-04` | Включить четыре режима HP NPC | Projection никогда не отправляет скрытое точное HP игроку |
| `D-05` | Не включать battle map | Game Board остаётся карточной доской состояния |
| `D-06` | Сделать ядро rule-agnostic | Stats и campaign rules динамические; D&D/SPECIAL — конфигурация, не колонки БД |
| `D-07` | Хранить израсходованные/удалённые сущности через status | История остаётся объяснимой; hard delete не используется в активной игре |
| `D-08` | Выполнять runtime-команды по HTTP | Socket.IO отвечает за подписку, room presence и committed updates |
| `D-09` | Реализовать Undo как компенсирующую транзакцию | Исходное событие не удаляется; создаётся новое `UNDO` событие |
| `D-10` | Отделить campaign от game session | Campaign хранит библиотеку и персонажей, session — текущее игровое состояние |

### Семантика действий MVP

- `ATTACK`: игрок вводит физический d20 и выбирает серверно известный modifier; сервер валидирует значение, вычисляет total и результат hit/miss против доступного AC.
- `DAMAGE`: физический бросок и modifier вычисляются сервером, после чего HP цели уменьшается с учётом разрешённых правил.
- `HEAL`: физический бросок и modifier вычисляются сервером, после чего HP увеличивается не выше `maxHp`, если GM-правило не разрешает превышение.
- `ABILITY_CHECK` и `SAVING_THROW`: сервер считает итог и журналирует его; автоматического изменения HP нет.
- `USE_ITEM`: эффект берётся из Item Template/Instance, а не из произвольного клиентского payload.
- `MANUAL_ADJUSTMENT`: доступен GM, требует reason и всегда создаёт audit event.
- Natural 1/20 и critical rules определяются настройкой кампании; GM может переопределить результат отдельной журналируемой командой.

## 👥 Роли, права и видимость

### Матрица разрешений

| Операция | GM | Player | Серверная проверка |
| --- | :---: | :---: | --- |
| Создать/открыть campaign и session | Да | Нет | `role === GM` |
| Approve участника и назначить character | Да | Нет | GM той же session |
| Создать/редактировать character | Да | Нет | Campaign membership |
| Выполнить action своим character | Да | Да | Ownership, session status, action policy |
| Изменить чужой HP/stat | Да | Нет | Только GM или рассчитанный разрешённый action |
| Создать Item/Enemy/Boss Template | Да | Нет | GM той же campaign |
| Grant/revoke/change item quantity | Да | Нет | GM и валидный target character |
| Use/equip собственный item | Да | Да | Ownership, item status, template flags |
| Spawn/remove encounter entity | Да | Нет | GM активной session |
| Выбрать видимую цель | Да | Да | Target projection + action policy |
| Pause/end session | Да | Нет | GM активной session |
| Просмотреть полный log и выполнить Undo | Да | Нет | GM и latest reversible event |

Сокрытие кнопки в View не считается защитой. Каждый controller вызывает единый `PermissionService`, а repository-запросы всегда scoped по `campaignId`/`sessionId`, чтобы знание чужого UUID не давало доступа к сущности.

### Проекции состояния

| Поле/данные | GM projection | Owner projection | Other player projection |
| --- | --- | --- | --- |
| Собственный character и inventory | Полностью | Полностью | Только campaign-visible поля |
| Точный HP союзника | Полностью | Полностью | По campaign setting |
| HP врага/босса | Полностью | По `hpVisibilityMode` | По `hpVisibilityMode` |
| Enemy attacks, weaknesses, master notes | Полностью | Только явно public | Только явно public |
| Не найденные Item Templates | Полностью | Не передаются | Не передаются |
| Player session token и GM token | Никогда в DTO/log | Только собственная HttpOnly cookie | Никогда |
| Event log | Полный | Отфильтрованный public/owner | Отфильтрованный public/owner |

Для WebSocket нельзя делать один broadcast полного объекта на всю session room. `ProjectionService` строит GM, party и owner payload; персональные сокеты получают только разрешённую версию события или snapshot.

### Локальная аутентификация

1. При первом запуске сервер создаёт одноразовый bootstrap code для GM и выводит его в локальные app logs; в БД хранится только hash.
2. После claim мастер получает HttpOnly, `SameSite=Strict` session cookie с ролью GM.
3. Join code идентифицирует комнату, но не даёт права игрока; заявка остаётся `PENDING` до подтверждения мастером.
4. После approve браузер игрока получает отдельную HttpOnly session cookie, привязанную к participant и session.
5. HTTP mutations используют CSRF token, Socket.IO проверяет origin, cookie и session membership во время handshake и reconnect.
6. Join/bootstrap endpoints имеют rate limit; секреты, cookies и GM-only payload исключаются из application logs.

Если bootstrap code потерян до claim, host может явно перевыпустить его командой внутри app-контейнера; операция инвалидирует предыдущий code и журналируется. После успешного claim автоматический перевыпуск запрещён без GM credential или явного recovery-процесса на host.

## 🏗️ Целевая архитектура

### Архитектурный обзор

```mermaid
flowchart TB
    accTitle: D&D Companion Target Architecture
    accDescr: Модульный монолит принимает авторизованные HTTP-команды, атомарно сохраняет состояние и события, затем отправляет персонализированные обновления браузерным клиентам через WebSocket

    subgraph clients ["👤 Browser clients"]
        gm_client[👤 GM client]
        player_client[👤 Player client]
        client_store[📥 Versioned client cache]
        gm_client --> client_store
        player_client --> client_store
    end

    subgraph transport ["🌐 Transport and MVC"]
        http_controllers[🌐 HTTP controllers]
        socket_gateway[🔌 Socket gateway]
        shared_contracts[📋 Zod contracts]
    end

    subgraph application ["⚙️ Application and domain"]
        permission_service[🔐 Permission service]
        application_services[⚙️ Application services]
        domain_engine[⚙️ Game domain engine]
        projection_service[🔒 Projection service]
    end

    subgraph persistence ["💾 Persistence"]
        repositories[💾 Repositories]
        postgres[(💾 PostgreSQL)]
        media_volume[(💾 Media volume)]
    end

    client_store -->|HTTP commands| http_controllers
    client_store -->|Subscribe| socket_gateway
    shared_contracts --> http_controllers
    http_controllers --> permission_service
    permission_service --> application_services
    application_services --> domain_engine
    domain_engine --> repositories
    repositories --> postgres
    application_services --> media_volume
    application_services -->|Committed changes| projection_service
    projection_service --> socket_gateway
    socket_gateway -->|Projected updates| client_store

    classDef client fill:#ede9fe,stroke:#7c3aed,stroke-width:2px,color:#3b0764
    classDef app fill:#dbeafe,stroke:#2563eb,stroke-width:2px,color:#1e3a5f
    classDef data fill:#dcfce7,stroke:#16a34a,stroke-width:2px,color:#14532d

    class gm_client,player_client,client_store client
    class http_controllers,socket_gateway,shared_contracts,permission_service,application_services,domain_engine,projection_service app
    class repositories,postgres,media_volume data
```

### Компоненты и ответственность

| Компонент | Ответственность | Не должен делать |
| --- | --- | --- |
| React View | Рендер, локальный draft ввода, optimistic feedback без optimistic mutation | Самостоятельно считать authoritative HP |
| HTTP Controllers | Parse, Zod validation, auth context, status/error mapping | Содержать игровые правила |
| Socket Gateway | Handshake, rooms, delivery, reconnect signal | Записывать game state |
| Application Services | Use cases, транзакционные границы, idempotency | Возвращать raw DB rows клиенту |
| Domain Engine | Dice/action/item/HP invariants и inverse change set | Знать Express, Socket.IO или SQL |
| Permission Service | Role, ownership, visibility и action policy | Полагаться на состояние UI |
| Projection Service | GM/party/owner DTO и event payload | Передавать master-only поля игроку |
| Repositories | Scoped queries, locking, atomic updates, migrations | Решать UX или transport concerns |
| PostgreSQL | Durable state, constraints, audit events, version order | Выполнять клиентскую бизнес-логику |

### Структура репозитория

```text
dnd_companion/
├── apps/
│   ├── server/
│   │   ├── src/controllers/
│   │   ├── src/gateways/
│   │   ├── src/application/
│   │   ├── src/domain/
│   │   ├── src/infrastructure/
│   │   └── test/
│   └── web/
│       ├── src/app/
│       ├── src/features/
│       ├── src/views/
│       ├── src/components/
│       └── e2e/
├── packages/
│   ├── contracts/
│   ├── config/
│   └── testkit/
├── db/
│   ├── migrations/
│   └── seeds/
├── infra/
│   └── docker/
├── docs/
│   ├── decisions/
│   └── implementation-master-plan.md
├── uploads/                 # Mount point; contents not committed
├── compose.yaml
├── .env.example
└── pnpm-workspace.yaml
```

### Технический baseline

| Область | Выбор | Причина в контексте проекта |
| --- | --- | --- |
| Workspace | `pnpm` monorepo | Общие contracts/config без публикации пакетов |
| Frontend | React + Vite + TypeScript | Ролевые interactive views и responsive component model |
| HTTP/MVC | Express + TypeScript | Прямое соответствие требованиям и простой локальный runtime |
| Real-time | Socket.IO | Rooms, reconnect и browser client из коробки |
| Validation | Zod в `packages/contracts` | Одинаковые command/DTO schemas на границе client/server |
| Database | PostgreSQL | Транзакции, constraints, locking и persistent volume |
| ORM | Drizzle ORM | Typed schema при сохранении явного контроля SQL и locks |
| Unit/integration | Vitest | Один TypeScript test runner для web/domain/server |
| E2E | Playwright | Несколько browser contexts для GM/player сценариев |
| Containerization | Docker + Docker Compose | Одна команда запуска и LAN-доступ |

Архитектура остаётся одним deployable app-контейнером. Backend в production отдаёт собранный SPA, поэтому клиенты используют same-origin HTTP/WebSocket и не требуют отдельной настройки CORS.

В MVP клиентский versioned session cache реализуется небольшим React context/reducer, а form/draft state остаётся внутри feature-компонентов. Redux-подобный global state framework добавляется только по ADR, если собственный reducer перестанет сохранять ясные границы.

## 💾 Модель данных и консистентность

Диаграммы ниже концептуальные. Точные типы, индексы, check constraints и cascade/restrict правила фиксируются миграциями в `P1`; runtime-значимые сущности не удаляются каскадно.

### Состав агрегатов MVP

| Агрегат | Обязательное состояние | Примечание к хранению |
| --- | --- | --- |
| Campaign | Name, status, rule schema/version, stat definitions, visibility settings | Долгоживущая граница библиотек и настроек |
| GameSession | Join code metadata, status, current scene, `stateVersion`, timestamps | Combat round/turn fields резервируются для MVP+ |
| Player/Participant | Display name, role, approval status, character assignment, token hash | Credential никогда не входит в projection |
| Character | Owner, avatar, current/max/temporary HP, AC, level, initiative, status, notes | Stats, inventory, equipment и effects хранятся связями |
| ItemTemplate | Description, icon, category, rarity, weight, stack/consume/equip flags, tags, notes | Effect payload имеет discriminator и schema version |
| ItemInstance | Owner, quantity, durability, charges, equipped, custom name/overrides, status | Израсходованный instance остаётся в истории |
| EnemyTemplate | Type, icon, HP, AC, stats, attacks, resistances, weaknesses, notes | Public и GM-only данные разделяются до projection |
| EncounterEntity | Template, display name, HP/temp HP, initiative, visibility, effects, status | Множество instances могут ссылаться на один template |
| GameAction | Initiator, actor, target, roll, modifiers, result, HP/stat delta, used item | Хранит рассчитанный сервером результат команды |
| GameEvent | Author, type, action reference, change/inverse sets, event/state versions | Append-only audit и основа последнего Undo |
| MediaAsset | Generated key, MIME, size, checksum, owner campaign, status | Binary лежит в persistent volume, не в PostgreSQL |

JSONB используется только для версионированных расширяемых payload, проверяемых discriminated Zod schema. Поля, участвующие в ownership, поиске, constraints, locks или частых updates, остаются нормализованными колонками.

### Campaign, session и characters

```mermaid
erDiagram
    accTitle: Campaign Session Character Model
    accDescr: Основные связи долгоживущей кампании, игровых сессий, участников, персонажей и настраиваемых характеристик

    CAMPAIGN ||--o{ GAME_SESSION : "opens"
    CAMPAIGN ||--o{ PLAYER : "registers"
    CAMPAIGN ||--o{ CHARACTER : "owns"
    CAMPAIGN ||--o{ STAT_DEFINITION : "defines"
    GAME_SESSION ||--o{ SESSION_PARTICIPANT : "includes"
    PLAYER ||--o{ SESSION_PARTICIPANT : "joins"
    PLAYER o|--o{ CHARACTER : "owns"
    CHARACTER o|--o{ SESSION_PARTICIPANT : "assigned to"
    CHARACTER ||--o{ CHARACTER_STAT : "has"
    STAT_DEFINITION ||--o{ CHARACTER_STAT : "instantiates"

    CAMPAIGN {
        uuid id PK "Primary key"
        string name "Display name"
        jsonb rules "Versioned rules"
        string status "Lifecycle"
    }

    GAME_SESSION {
        uuid id PK "Primary key"
        uuid campaign_id FK "Campaign"
        bigint state_version "Monotonic version"
        string status "Lobby or active"
    }

    PLAYER {
        uuid id PK "Primary key"
        uuid campaign_id FK "Campaign"
        string display_name "Player name"
        string status "Active state"
    }

    SESSION_PARTICIPANT {
        uuid id PK "Primary key"
        uuid session_id FK "Session"
        uuid player_id FK "Player"
        uuid character_id FK "Assignment"
        string role "GM or player"
        string token_hash "Credential hash"
    }

    CHARACTER {
        uuid id PK "Primary key"
        uuid campaign_id FK "Campaign"
        uuid owner_player_id FK "Owner"
        int current_hp "Current HP"
        int max_hp "Maximum HP"
    }

    STAT_DEFINITION {
        uuid id PK "Primary key"
        uuid campaign_id FK "Campaign"
        string key "Stable key"
        boolean player_visible "Visibility"
    }

    CHARACTER_STAT {
        uuid character_id PK,FK "Character"
        uuid definition_id PK,FK "Definition"
        int value "Base value"
        int modifier "Calculated modifier"
    }
```

### Inventory

```mermaid
erDiagram
    accTitle: Inventory Template Instance Model
    accDescr: Каталог шаблонов предметов отделён от выданных экземпляров, их эффектов, владельцев и persistent media assets

    CAMPAIGN ||--o{ ITEM_TEMPLATE : "catalogs"
    ITEM_TEMPLATE ||--o{ ITEM_INSTANCE : "instantiates"
    ITEM_TEMPLATE ||--o{ ITEM_TEMPLATE_EFFECT : "defines"
    CHARACTER ||--o{ ITEM_INSTANCE : "owns"
    MEDIA_ASSET o|--o{ ITEM_TEMPLATE : "illustrates"

    CAMPAIGN {
        uuid id PK "Campaign"
        string name "Display name"
    }

    CHARACTER {
        uuid id PK "Character"
        uuid campaign_id FK "Campaign"
    }

    ITEM_TEMPLATE {
        uuid id PK "Primary key"
        uuid campaign_id FK "Campaign"
        string name "Item name"
        jsonb properties "Typed properties"
        string status "Catalog state"
    }

    ITEM_INSTANCE {
        uuid id PK "Primary key"
        uuid template_id FK "Template"
        uuid owner_character_id FK "Owner"
        int quantity "Nonnegative count"
        string status "Active or consumed"
    }

    ITEM_TEMPLATE_EFFECT {
        uuid id PK "Primary key"
        uuid template_id FK "Template"
        string effect_type "Heal or modifier"
        jsonb parameters "Validated payload"
    }

    MEDIA_ASSET {
        uuid id PK "Primary key"
        string storage_key "Generated path"
        string mime_type "Validated type"
        int size_bytes "Validated size"
    }
```

### Encounter, actions и audit

```mermaid
erDiagram
    accTitle: Encounter Action Audit Model
    accDescr: Активные противники создаются из шаблонов, действия изменяют session state, а append-only события задают порядок, аудит и данные для Undo

    CAMPAIGN ||--o{ ENEMY_TEMPLATE : "catalogs"
    GAME_SESSION ||--o{ ENCOUNTER_ENTITY : "contains"
    ENEMY_TEMPLATE ||--o{ ENCOUNTER_ENTITY : "instantiates"
    GAME_SESSION ||--o{ GAME_ACTION : "accepts"
    GAME_SESSION ||--o{ GAME_EVENT : "orders"
    GAME_ACTION o|--o{ GAME_EVENT : "produces"
    GAME_SESSION ||--o{ EFFECT_INSTANCE : "tracks"

    CAMPAIGN {
        uuid id PK "Campaign"
        string name "Display name"
    }

    GAME_SESSION {
        uuid id PK "Session"
        bigint state_version "Event order"
        string status "Lifecycle"
    }

    ENEMY_TEMPLATE {
        uuid id PK "Primary key"
        uuid campaign_id FK "Campaign"
        string type "Enemy or boss"
        int max_hp "Maximum HP"
        jsonb private_data "GM-only data"
    }

    ENCOUNTER_ENTITY {
        uuid id PK "Primary key"
        uuid template_id FK "Template"
        uuid session_id FK "Session"
        int current_hp "Current HP"
        string hp_visibility "Projection mode"
        string status "Active or defeated"
    }

    GAME_ACTION {
        uuid id PK "Primary key"
        uuid session_id FK "Session"
        uuid client_command_id "Idempotency key"
        string action_type "Action kind"
        jsonb result "Calculated result"
    }

    GAME_EVENT {
        bigint id PK "Ordered event ID"
        uuid session_id FK "Session"
        uuid game_action_id FK "Optional action"
        jsonb change_set "Before and after"
        jsonb inverse_set "Undo data"
    }

    EFFECT_INSTANCE {
        uuid id PK "Primary key"
        uuid session_id FK "Session"
        string target_type "Target kind"
        uuid target_id "Target identity"
        jsonb state "Deferred behavior"
    }
```

### Обязательные инварианты БД и domain layer

- `currentHp >= 0`; верхняя граница равна `maxHp`, кроме явно разрешённого GM/effect override.
- `currentHp == 0` атомарно переводит character или encounter entity в настроенное состояние `DOWN/UNCONSCIOUS/DEFEATED`.
- `quantity >= 0`, `charges >= 0`; переход к нулю переводит instance в `CONSUMED`, но не удаляет audit history.
- `quantity <= maxStack` для stackable item; non-stackable active instance имеет количество не больше единицы.
- `stateVersion` монотонно увеличивается ровно один раз на подтверждённую state-changing команду.
- `(sessionId, participantId, clientCommandId)` уникален и возвращает сохранённый результат при безопасном retry.
- `StatDefinition.key` уникален в пределах campaign; значения character ссылаются только на definition той же campaign.
- Любые template/instance/target relationships проверяют совпадение campaign/session scope.
- Session в `PAUSED/ENDED` отклоняет player actions; GM administrative commands разрешаются только явной policy.
- Runtime-команда, изменение aggregate, `GameAction`, `GameEvent` и increment версии фиксируются одной транзакцией.
- Tokens хранятся только как криптографические hashes; media хранится в volume, а в БД — generated storage key и metadata.

### Конкурентное использование предмета

`USE_ITEM` выполняется в транзакции с row lock или эквивалентным условным `UPDATE ... WHERE quantity > 0 AND status = 'ACTIVE'`. Только одна из двух конкурентных команд может уменьшить последнюю единицу. Проигравшая команда получает `409 ITEM_ALREADY_CONSUMED`, не меняет HP и не создаёт state-changing event.

### Undo последнего действия

1. Каждая reversible mutation заранее формирует нормализованный `changeSet` и `inverseSet` по затронутым полям.
2. GM может отменить только последнее неотменённое reversible event текущей session.
3. `UndoService` блокирует session/event rows, повторно проверяет, что событие всё ещё последнее, и применяет inverse set.
4. В той же транзакции создаётся `UNDO` event со ссылкой на исходное событие и новая `stateVersion`.
5. Исходные action/event не редактируются и не удаляются; повторный Undo той же операции отклоняется.
6. Необратимые административные операции должны явно помечаться `reversible = false` и показывать это GM до подтверждения.

Полное event sourcing для MVP не требуется: текущие таблицы остаются read model и источником snapshot, а append-only event log обеспечивает аудит, порядок и компенсирующую отмену.

## 🌐 API, команды и real-time протокол

### Группы HTTP endpoints

| Группа | Основные endpoints | Policy |
| --- | --- | --- |
| Bootstrap/auth | `POST /api/bootstrap/claim`, `POST /api/auth/logout` | One-time secret / authenticated |
| Campaigns | `GET/POST /api/campaigns`, `GET/PATCH /api/campaigns/:id` | GM; player gets projected read only |
| Sessions | `POST /api/sessions`, `POST /:id/start|pause|resume|end`, `GET /:id/state` | GM lifecycle; member snapshot |
| Join | `POST /api/sessions/join`, `GET /api/join/:requestId`, `POST /:id/approve|reject` | Pending-token poll; GM decision |
| Characters | CRUD routes, assignment route | GM CRUD; projected member read |
| Item catalog | CRUD `/api/item-templates`, media upload | GM only mutations |
| Inventory | `POST /characters/:id/items/grant`, revoke/quantity commands | GM only |
| Enemy catalog | CRUD `/api/enemy-templates` | GM only mutations |
| Encounter | spawn, patch visibility, remove | GM only; remove changes status |
| Actions | `POST /api/actions`, `POST /api/actions/:id/undo` | Action policy / GM-only Undo |
| Events | `GET /api/sessions/:id/events` | Role-filtered pagination |
| Operations | `GET /health/live`, `GET /health/ready` | No secrets in response |

Runtime actions используют общий envelope. Клиент отправляет raw roll и ссылки на серверно известные modifiers/effects, а не готовое новое HP:

```json
{
  "clientCommandId": "uuid",
  "sessionId": "uuid",
  "actorEntityId": "uuid",
  "actionType": "ATTACK",
  "targetEntityId": "uuid",
  "roll": {
    "dieType": "D20",
    "value": 17
  },
  "modifierKeys": ["ATTACK_PRIMARY"]
}
```

Подтверждённый ответ всегда содержит `actionId`, `eventId`, `stateVersion` и рассчитанный `result`. Ошибки имеют стабильный `code`, безопасное `message`, `fieldErrors` при validation failure и `requestId` для диагностики.

### Жизненный цикл команды

```mermaid
sequenceDiagram
    accTitle: Authoritative Command Lifecycle
    accDescr: Клиентская команда проходит валидацию, авторизацию, идемпотентную транзакцию и только после commit публикуется как персонализированное versioned update

    participant clients as 👤 Browser clients
    participant api as 🌐 HTTP API
    participant domain as ⚙️ Domain service
    participant db as 💾 PostgreSQL
    participant socket as 🔌 Socket gateway

    clients->>api: POST command + command ID
    api->>api: Validate auth and Zod schema
    api->>db: Check idempotency key

    alt Duplicate command
        db-->>api: Stored result and version
        api-->>clients: Existing successful result
    else New command
        api->>domain: Authorize and execute
        domain->>db: Begin and lock affected rows
        domain->>domain: Validate rules and calculate
        domain->>db: Save state action event version
        db-->>domain: Commit confirmed
        domain-->>api: Result event and version
        api-->>clients: Successful command result
        api->>socket: Publish committed change
        socket-->>clients: Projected ordered update
    end

    opt Client detects version gap
        clients->>api: GET authoritative snapshot
        api-->>clients: Projected snapshot and version
    end
```

### WebSocket contract

Socket.IO rooms используются для transport routing, но не заменяют projection. Клиент подписывается после успешного handshake; сервер сразу сообщает текущую version или требует snapshot refresh.

```json
{
  "eventId": 1042,
  "stateVersion": 87,
  "type": "character.updated",
  "occurredAt": "2026-09-10T14:30:00Z",
  "payload": {
    "characterId": "uuid",
    "currentHp": 6,
    "maxHp": 10
  }
}
```

Каждый авторизованный участник session получает envelope для каждой новой `stateVersion`. Если конкретное изменение ему не видно, сервер отправляет нейтральный `session.versionAdvanced` с пустым payload, не раскрывая реальный event type, target или данные. Это не создаёт искусственных gaps после скрытых GM/owner-only действий.

Клиент применяет update только если `stateVersion === localVersion + 1`; для `session.versionAdvanced` он лишь продвигает локальную version. Версии `<= localVersion` игнорируются, а настоящий gap вызывает `GET /state`. После reconnect клиент всегда запрашивает snapshot и не пытается восстановить истину только из пропущенных событий.

### Публикация после commit

Broadcast до commit запрещён. Если процесс завершился между commit и emit, reconnect восстановит snapshot. Если emit завершается ошибкой без остановки процесса, gateway журналирует failure и разрывает затронутые sockets, вынуждая безопасный reconnect. Для одного локального процесса отдельный broker/outbox-worker не нужен; `GameEvent` остаётся durable источником порядка и диагностики. Outbox становится отдельным ADR только при появлении нескольких app instances.

### Ошибки и конфликты

| HTTP | Код | Пример |
| ---: | --- | --- |
| `400` | `INVALID_REQUEST` | Повреждённый JSON или отсутствует обязательное поле |
| `401` | `AUTH_REQUIRED` | Нет/истёк session token |
| `403` | `ACTION_FORBIDDEN` | Player вызывает GM-only grant endpoint |
| `404` | `ENTITY_NOT_FOUND` | Target отсутствует в доступном scope |
| `409` | `VERSION_CONFLICT` | Редактирование устаревшей версии template |
| `409` | `ITEM_ALREADY_CONSUMED` | Последняя единица потрачена конкурентной командой |
| `422` | `ROLL_OUT_OF_RANGE` | Значение `25` для d20 |
| `422` | `ACTION_NOT_ALLOWED` | Action несовместим с actor/target/session state |

Global `expectedStateVersion` не блокирует каждую игровую команду: иначе независимые действия разных игроков создавали бы лишние конфликты. Актуальность обеспечивают транзакционная проверка текущих сущностей, row locks и resource-level versions; global version используется для упорядочивания клиентских updates.

## 🎨 UX и экраны

### Преобразование исходного макета

Макет задаёт узнаваемую вертикальную композицию: boss HP и boss card, ряд врагов, ряд персонажей, веер предметов, блок характеристик и быстрые GM-кнопки по краям. Реализация сохраняет эту иерархию, но не фиксирует три карты в каждом ряду и не переносит wide canvas на телефон.

### Визуальные референсы

Файлы в `requirements/assets_examples` используются как styleboard, а не как источник копируемых UI-элементов. Итоговое направление — **тёмный фэнтезийный игровой стол** с тёплым деревом, латунными акцентами, компактными карточками и хорошо читаемыми slate-панелями; parchment применяется локально для lore/описаний, а не как шумный фон под весь интерфейс.

| Референс | Что берём в дизайн-систему | Что не переносим |
| --- | --- | --- |
| [colors.png](../requirements/assets_examples/colors.png) | Parchment/ink контраст, тёмные полупрозрачные панели, warm fantasy mood | Карта, grid, мелкие боковые иконки и высокая визуальная плотность |
| [colors2.png](../requirements/assets_examples/colors2.png) | Shield/heart stat glyphs, быстрые цветовые маркеры участников, крупные числа | Полноширинную яркую заливку строк и зависимость смысла только от цвета |
| [gwent gamefield.png](<../requirements/assets_examples/gwent gamefield.png>) | Dark wood board, упорядоченные игровые ряды, portrait cards, brass selected state | Игровые ассеты Gwent, чрезмерное количество чисел и card overlap |
| [stats.png](../requirements/assets_examples/stats.png) | Charcoal stat panels, angular fantasy frames, condensed labels, tabs и stat tiles | Копирование D&D Beyond, desktop-only плотность и слишком мелкие controls |

Референсы могут быть защищёнными скриншотами сторонних продуктов. Они не включаются в runtime bundle. Production backgrounds, borders, icons и textures создаются специально для проекта или берутся из источников с подтверждённой лицензией и записью в `ATTRIBUTIONS.md`.

### Палитра и design tokens

Базовые значения взяты из доминирующих и точечно sampled цветов референсов. Они служат стартом для прототипа; до merge каждый semantic pair проходит автоматическую contrast-проверку и визуальную проверку на реальных экранах.

```css
:root {
  /* Table and panels */
  --color-bg-void: #130603;
  --color-bg-wood: #3a2517;
  --color-surface: #262727;
  --color-surface-raised: #323739;
  --color-frame: #646991;

  /* Parchment and typography */
  --color-parchment: #c9b795;
  --color-parchment-light: #e6e9a8;
  --color-ink: #231d19;
  --color-text: #ebeae7;
  --color-text-muted: #afafad;
  --color-brass: #c69c6b;

  /* Semantic accents */
  --color-health: #00a653;
  --color-focus: #00aef0;
  --color-warning: #fff79a;
  --color-damage: #f59578;
  --color-effect: #f49abf;
  --color-inactive: #555555;

  /* Type and shape */
  --font-display: "Cinzel", Georgia, serif;
  --font-ui: "Source Sans 3", system-ui, sans-serif;
  --radius-card: 8px;
  --radius-panel: 10px;
  --shadow-card: 0 10px 28px rgb(19 6 3 / 45%);
}
```

Правила применения:

- `bg-void/bg-wood` формируют спокойную глубину board; texture/gradient не должен проходить под мелким текстом.
- `surface/surface-raised` используются для action, log и character panels; основной текст — `color-text`.
- `parchment/ink` используются для item lore, descriptions, GM notes и редких modal sheets.
- `brass` обозначает рамку, selected state и декоративные делители, но не заменяет focus ring.
- `health`, `warning`, `damage`, `effect` сопровождаются icon + label + числом; цвет никогда не является единственным сигналом.
- Яркие participant accents из `colors2.png` применяются как узкая полоса, avatar ring или badge, а не как фон целого экрана.
- На dark panel проектный minimum contrast для обычного текста — `4.5:1`; комбинация, не прошедшая gate, заменяется, даже если она ближе к референсу.

### Типографика, формы и изображения

- `Cinzel` используется только для campaign names, персонажей, boss names и H1/H2-equivalent display labels; body и controls используют `Source Sans 3`.
- Числа HP, AC, roll total и modifiers получают tabular numerals, чтобы значение не прыгало по ширине при live update.
- Stat tile состоит из компактного uppercase label, крупного modifier и меньшего base value; grid строится через `auto-fit`, поэтому одинаково поддерживает SPECIAL, D&D и custom stats.
- AC отображается shield badge, HP — bar + число + status label, initiative после MVP — отдельный badge; silhouette не заменяет текстовый accessible name.
- Карты enemy/item/character используют portrait ratio, верхний identity zone, центральный art/icon и нижний status/HP zone; selected card получает brass outline и явный текстовый state.
- Fantasy frame создаётся CSS border/pseudo-elements или оригинальным SVG с angular/notched corners. Орнамент не должен уменьшать touch target или пересекать текст.
- Display и UI fonts поставляются локально как WOFF2 вместе с license files; работа LAN-приложения не зависит от Google Fonts/CDN.
- Uploaded portraits получают server-generated thumbnail для card view, а оригинал используется только в detail view; `object-fit: cover` не изменяет исходный файл.
- Все анимации HP delta, hover и selection имеют reduced-motion вариант; feedback остаётся понятным без движения.

| Viewport | Компоновка | Постоянно доступно |
| --- | --- | --- |
| Desktop GM | Header, центральный encounter board, правая detail/action panel, нижний inventory dock, GM drawer | Session state, выбранная цель, quick action, Undo |
| Desktop Player | Encounter board + собственная detail/action panel без GM controls | HP, stats, inventory, action |
| Tablet | Две колонки; горизонтальные lists врагов/party; collapsible GM tools | HP, target, action bar |
| Mobile | Tabs `Encounter / Character / Inventory / Log`, горизонтальные cards, sticky action bar | Собственный HP, effects, основное action |

Карты boss/enemy/player используют общий responsive component и различающиеся projections. Списки virtual/grid-friendly и не предполагают фиксированного количества сущностей.

### Экранный backlog

| Экран | Основной сценарий | MVP gate |
| --- | --- | --- |
| Bootstrap/Start | Claim GM, создать или открыть campaign | Повторный запуск открывает сохранённую campaign |
| Lobby | Join code, pending users, approve, character assignment | Два player browser contexts входят в одну session |
| Game Board | Boss/enemies/party/inventory/selected details | Update HP виден без refresh |
| Character Sheet | HP, AC, stats, effects summary, equipment, inventory, notes | Owner и GM видят допустимые данные |
| GM Library | Characters, Items, Enemies, Bosses, campaign settings | CRUD и spawn/grant работают через server policy |
| Action Dialog | Actor, action, target, die, raw value, modifier, preview | Основное действие укладывается в 2–3 взаимодействия после выбора actor |
| Event Log | Chronology, filters, result, author, Undo | Полный GM log и filtered player log |

### Критические UX-правила

- Подписи исправляются на однозначные `Нанести урон` и `Вылечить`; визуальная инверсия `+HP/-HP` из mock не переносится.
- HP update сопровождается краткой анимацией delta, но итог берётся только из server response/update.
- До подтверждения команды кнопка блокируется по `clientCommandId`, повторный tap безопасно возвращает тот же результат.
- Состояния `connecting`, `reconnecting`, `stale`, `paused` и `forbidden` видны пользователю и не маскируются spinner без текста.
- Target picker показывает только разрешённые цели и их player projection; сервер всё равно повторяет проверку.
- GM controls находятся в отдельной toolbar/drawer и физически отсутствуют в player component tree, но это не заменяет server auth.
- Touch targets, keyboard focus, color contrast и screen-reader labels входят в component definition of done.
- Upload принимает только проверенные raster-форматы `PNG/JPEG/WebP`, ограничивает размер, сверяет MIME magic bytes и генерирует storage key; SVG и клиентский file path не принимаются.

## ✍️ План поставки и декомпозиция

### Оценочные допущения

Оценка ниже предполагает двух full-stack разработчиков, доступного на review product owner/GM и part-time QA/design. При такой команде MVP занимает ориентировочно 10–12 календарных недель; для одного разработчика разумный диапазон — 16–20 недель. Это диапазон планирования, а не обещание даты: после `P0` он пересчитывается по утверждённому UI и первым техническим spikes.

| Фаза | Диапазон | Зависит от | Выходной gate |
| --- | ---: | --- | --- |
| `P0` Scope и ADR | 3–5 дней | — | Решения/контракты утверждены |
| `P1` Foundation | 5–7 дней | `P0` | Compose + migrations + health |
| `P2` Sessions и access | 6–8 дней | `P1` | GM/player lobby и запреты |
| `P3` Realtime character slice | 8–12 дней | `P2` | `AC-01`, `AC-04`, `AC-05` |
| `P4` Inventory | 7–10 дней | `P3` | `AC-02`, `AC-07` |
| `P5` Encounter | 6–9 дней | `P3`, `P4` | Enemy/Boss actions и fog |
| `P6` Audit и Undo | 5–7 дней | Audit foundation из `P3` | `AC-08` |
| `P7` Responsive UX и media | 7–10 дней, параллельно | `P2`, затем интеграция `P3–P6` | UX-01..06 |
| `P8` Hardening и release | 7–10 дней | `P3–P7` | Все acceptance/release gates |

### Ориентировочный календарь

Диаграмма использует условный старт 14 сентября 2026 года. Даты должны быть перебазированы на фактический kickoff; важны зависимости и параллельная UI-ветка.

```mermaid
gantt
    accTitle: D&D Companion MVP Roadmap
    accDescr: Условный десятинедельный план от фиксации решений через вертикальные продуктовые срезы к hardening и MVP release

    title D&D Companion MVP roadmap
    dateFormat YYYY-MM-DD
    axisFormat %b %d

    section 📋 Direction
        Scope and ADRs                 :crit, p0, 2026-09-14, 5d
        Architecture baseline          :milestone, m0, after p0, 0d

    section 🔧 Platform
        Foundation and Compose         :crit, p1, after p0, 7d
        Sessions and access            :crit, p2, after p1, 8d

    section ⚙️ Vertical slices
        Realtime character actions     :crit, p3, after p2, 12d
        Inventory transactions         :crit, p4, after p3, 10d
        Encounter and visibility       :crit, p5, after p4, 9d
        Audit UI and Undo              :crit, p6, after p5, 7d

    section 🎨 Experience
        Responsive design system       :ux1, after p2, 15d
        Integrated screens and media   :ux2, after ux1, 20d

    section 🚀 Release
        Hardening and acceptance       :crit, p8, after p6, 9d
        MVP release                    :milestone, release, after p8, 0d
```

### P0 — Scope, contracts и ADR

- Подтвердить `D-01..D-10`, MVP/MVP+ границу и test load envelope.
- Нарисовать user flows GM/player для lobby, action, item use, Undo и reconnect.
- Зафиксировать ADR: modular monolith, HTTP commands + WebSocket events, Drizzle, projection boundary, Undo model.
- Описать Zod envelope, error taxonomy, event/version rules и permission decision table.
- Подготовить low-fidelity responsive layouts на основе `S.pdf` и styleboard на основе четырёх файлов `assets_examples`.
- Зафиксировать palette/type/shape tokens, original-asset policy и первые board/card/stat prototypes.

**Exit:** нет открытого решения, меняющего БД, security boundary или основной action flow.

### P1 — Foundation

- Создать workspace, TypeScript configs, lint/format/test commands и shared contracts package.
- Поднять `app + postgres` в Compose, bind `0.0.0.0`, persistent db/media volumes и `.env.example`.
- Настроить app entrypoint: дождаться PostgreSQL, применить idempotent migrations и только затем открыть readiness.
- Добавить `/health/live`, `/health/ready`, structured logs, request/command correlation IDs.
- Создать initial Drizzle schema/migrations, seed demo campaign и migration smoke test.
- Настроить CI: typecheck, lint, unit, integration, build, migration-from-empty.

**Exit:** чистая машина запускает приложение одной командой; restart сохраняет seed data; readiness отражает доступность DB.

### P2 — Campaign, session и access control

- Реализовать GM bootstrap claim, token hashing, cookies/CSRF и logout.
- Реализовать campaign CRUD/open и session lifecycle `LOBBY/ACTIVE/PAUSED/ENDED`.
- Реализовать join code, pending request, approve/reject и character assignment.
- Показать в Lobby доступный LAN URL, join code и диагностику недоступного host address; QR оставить для MVP+.
- Создать `PermissionService`, scoped repositories и первые negative authorization tests.
- Собрать Start/Lobby views и role-aware navigation shell.

**Exit:** GM и минимум два независимых browser contexts входят в session; player direct GM API получает `403` без state change.

### P3 — Realtime character/action vertical slice

- Реализовать Character, StatDefinition/CharacterStat, HP/AC и GM manual adjustments.
- Реализовать общий command pipeline, idempotency keys, GameAction/GameEvent и `stateVersion`.
- Реализовать DiceService для d4/d6/d8/d10/d12/d20/d100 и custom range policy.
- Реализовать `ATTACK`, `DAMAGE`, `HEAL`, `ABILITY_CHECK`, `SAVING_THROW` и server modifiers.
- Реализовать Socket.IO handshake/rooms, role projections, ordered updates и reconnect snapshot.
- Собрать минимальный Game Board, Character Sheet и Action Dialog.

**Exit:** автоматизированы `AC-01`, `AC-04`, `AC-05`; refresh/reconnect не теряет состояние, stale event не откатывает UI.

### P4 — Inventory vertical slice

- Реализовать Item Template/Instance/Effect и GM Library catalog CRUD.
- Реализовать grant, revoke, quantity adjustment, owner inventory projection и immediate update.
- Реализовать `USE_ITEM` с серверным эффектом, row locking, consume status и idempotent retry.
- Реализовать equip/unequip state без автоматических equipment bonuses; расчёт bonuses остаётся MVP+.
- Добавить inventory cards, item details и player quick use flow.

**Exit:** автоматизированы `AC-02` и `AC-07`; player не создаёт и не выдаёт item через прямой API.

### P5 — Enemy, Boss и encounter vertical slice

- Реализовать Enemy/Boss Template и создание множества EncounterEntity из одного template.
- Реализовать spawn, rename, HP adjustment, target selection и статусы `ACTIVE/DEFEATED/REMOVED`.
- Реализовать четыре `hpVisibilityMode` и projection tests, доказывающие отсутствие exact HP/private data.
- Интегрировать attack/damage/heal с character и encounter targets.
- Собрать boss/enemy board zones и GM encounter controls; boss phases оставить как расширяемые поля без runtime automation.

**Exit:** GM управляет произвольным количеством врагов; player видит только разрешённый режим HP и не получает hidden fields в network payload.

### P6 — Event Log и Undo

- Вывести уже накапливаемые GameEvent в paginated GM/player Event Log.
- Добавить фильтры actor/action/target/time и человекочитаемые descriptions.
- Реализовать latest reversible event lookup, row locking, inverse transaction и `UNDO` event.
- Добавить GM confirmation с preview затрагиваемых полей и понятные conflict states.
- Проверить Undo для HP, grant/revoke, item use и manual adjustment.

**Exit:** автоматизирован `AC-08`; audit history остаётся append-only и согласованной у всех клиентов.

### P7 — Responsive UX, feedback и media

- Создать tokens/components для cards, HP bars, status badges, dialogs, drawers, tabs и sticky action bar.
- Реализовать dark wood/charcoal/parchment layers, brass selection, participant accents и fantasy frames по утверждённым design tokens.
- Реализовать desktop/tablet/mobile layouts, role-aware route guards и отсутствие GM components в player render tree.
- Добавить HP delta feedback, loading/retry/offline/reconnecting/paused states.
- Реализовать безопасную загрузку иконок, defaults, persistent media volume и cleanup policy для orphan assets.
- Подготовить локальные WOFF2/fonts, оригинальные icons/textures и `ATTRIBUTIONS.md`; reference screenshots не включать в build.
- Пройти keyboard/screen-reader/contrast/touch-target review и real-device smoke tests.

**Exit:** UX-01..UX-06 подтверждены на согласованной device matrix; основные боевые действия требуют не более 2–3 взаимодействий после выбора actor.

### P8 — Hardening и release

- Прогнать полный multi-client E2E, authorization, concurrency, latency и Docker restart suites.
- Добавить Playwright visual regression для Game Board, cards, stat grid, HP states и четырёх viewport baselines.
- Проверить migrations forward/rollback procedure, backup/restore instructions и corrupted config handling.
- Выполнить threat review upload/auth/projection/log redaction и устранить high/critical findings.
- Собрать production image, demo seed, operator README и troubleshooting/runbook.
- Провести GM-led rehearsal полной короткой сессии и зафиксировать только release-blocking defects.

**Exit:** выполнены все `AC-01..AC-08`, release checklist и Definition of Done; campaign переживает restart без потери state/media.

## 🧪 Стратегия тестирования и критерии выпуска

### Уровни тестирования

| Уровень | Что проверяет | Обязательные области |
| --- | --- | --- |
| Domain unit | Чистые правила без I/O | Dice range, HP bounds, critical rules, item effects, inverse sets |
| Permission/projection unit | Decision tables и отсутствие утечек | GM/player/owner/other, все HP modes, master notes |
| Repository integration | Реальный PostgreSQL и constraints | Transactions, locks, idempotency, versions, soft statuses |
| API contract | Zod request/response/error schemas | Все mutations, `401/403/409/422`, scope isolation |
| Socket integration | Ordering, rooms, reconnect | Duplicate/stale/gap/no-op events, personalized payloads |
| Playwright E2E | Несколько browser contexts | Lobby, actions, inventory, encounter, Undo |
| Docker system | Production-like containers/volumes | Fresh install, restart, migration, health/readiness |
| Manual UX | Физические устройства и игровая репетиция | Phone/tablet/desktop, 2–3 interactions, readability |

Критические permission branches, transaction conflict paths и projection rules должны иметь явный тест на каждый результат decision table; общий процент coverage не заменяет эти проверки.

### Трассировка acceptance criteria

| AC | Автоматизированный сценарий | Уровень | Фаза |
| --- | --- | --- | --- |
| `AC-01` | Три clients получают HP `10 → 6` без refresh и с одной version | Socket integration + E2E | `P3` |
| `AC-02` | Grant potion виден owner и GM, отсутствует у другого player | API + projection + E2E | `P4` |
| `AC-03` | Player grant request получает `403`, DB/event count не меняются | API integration | `P2/P4` |
| `AC-04` | d20 value `25` получает `422`, state/version не меняются | Domain + API | `P3` |
| `AC-05` | Disconnect/reconnect заменяет cache последним snapshot | Socket integration + E2E | `P3` |
| `AC-06` | `7/10 HP` и два items сохраняются после Compose restart | Docker system | `P8` |
| `AC-07` | Два конкурентных use requests дают один success и один conflict | PostgreSQL integration | `P4` |
| `AC-08` | Ошибочный damage 20 компенсируется, создаётся Undo event | Integration + E2E | `P6` |

### Нефункциональные release gates

- P95 от commit команды до отрисованного update на подключённом LAN client меньше `500 ms` в согласованном test envelope.
- Planning envelope: 1 GM + 12 players, 50 encounter entities, 500 item instances и burst 20 команд; это нагрузочный сценарий, а не искусственный product limit.
- Любой version gap и reconnect сходятся к authoritative snapshot без ручного refresh.
- Перезапуск app и PostgreSQL containers не теряет campaign, session state, event log или media.
- Player snapshots/events не содержат GM-only keys даже как `null`, masked strings или вложенный raw payload.
- Все state-changing endpoints имеют positive, forbidden, invalid и conflict tests, где применимо.
- Migrations проходят на пустой БД и на копии предыдущей release schema; процедура backup/restore задокументирована.
- Нет открытых critical/high security defects и release-blocking data consistency defects.

### Общая Definition of Done для work item

- Acceptance criterion сформулирован до реализации и связан с требованием.
- Domain rule находится в service/domain layer, а не в controller или React component.
- Command schema и projected DTO типизированы в `packages/contracts`.
- Permission и visibility проверяются сервером и покрыты negative test.
- State mutation транзакционна, идемпотентна и создаёт корректный audit event.
- UI имеет loading/error/retry/reconnect states и работает на целевых viewport.
- Unit/integration/E2E тесты добавлены пропорционально риску и проходят в CI.
- Migration, документация и observability обновлены, если меняются данные или operation flow.

## ⚠️ Риски, трассировка требований и следующие этапы

### Основные риски

| Риск | Ранний сигнал | Снижение риска |
| --- | --- | --- |
| Утечка GM-only данных | Raw DB object попадает в DTO/event | Projection allowlists, snapshot/event leakage tests |
| Расхождение клиентов | Пропущенные или переставленные versions | Monotonic version, gap detection, full reconnect snapshot |
| Двойной расход item | Quantity становится отрицательным | DB constraint, row lock/conditional update, concurrency test |
| Undo повреждает новое состояние | Между action и Undo появилась mutation | Разрешать только latest reversible event под session lock |
| Controllers превращаются в game engine | Правила дублируются между routes | Чистые domain services и architecture review checklist |
| Dynamic stats усложняют modifiers | Клиент отправляет произвольный bonus | Stable stat/action keys, server lookup, versioned campaign rules |
| Mobile UI становится копией wide mock | Горизонтальный zoom/мелкие targets | Tabs, sticky actions, early device prototype в `P0/P2` |
| Референсные скриншоты ошибочно становятся production assets | В build появляются файлы из `requirements/assets_examples` | Original/licensed asset registry, `ATTRIBUTIONS.md`, CI asset audit |
| Upload повреждает host или раскрывает path | SVG/path traversal/большие файлы | Raster allowlist, magic bytes, random keys, size limit, volume isolation |
| Локальный bootstrap перехватывается | Первый LAN client claim-ит GM | One-time secret в host logs, expiry, hash, claim audit |
| Scope creep к полноценному VTT | Появляются map/spell/compendium задачи | Обязательное change control и MVP/MVP+ матрица |

### Матрица трассировки требований

| Группа требований | Статус | Реализация | Проверка |
| --- | --- | --- | --- |
| `FR-SESSION-01..03` | MVP | `P2/P3` | Lobby E2E, reconnect test |
| `FR-CHAR-01..04` | MVP | `P3` | HP/domain/manual audit tests |
| `FR-DICE-01..05` | MVP | `P3` | Dice boundary + action E2E |
| GameAction types | MVP; effects removal deferred | `P3/P4/P5` | Contract/domain suites |
| `FR-ITEM-01..05`, `07` | MVP | `P4` | Grant/use/concurrency tests |
| `FR-ITEM-06` | Equip state MVP; bonuses MVP+ | `P4`, затем `R1.1` | State test, затем modifier tests |
| `FR-ITEM-08` | MVP+ | `R1.1` | Drag/drop permission E2E |
| `FR-ENEMY-01..03` | MVP | `P5` | Spawn/visibility/leakage tests |
| `FR-ENEMY-04` | Base Boss MVP; phases MVP+ | `P5`, затем `R1.3` | Boss CRUD, затем phase tests |
| `FR-COMBAT-01..05` | MVP+ | `R1.1` | Turn lifecycle tests |
| Effects and conditions | MVP+; schema reserved | `R1.1` | Duration/periodic effect tests |
| `NFR-RT-01..06` | MVP | `P3/P8` | Ordering, reconnect, latency |
| `FR-LOG-01..04` | MVP | Foundation `P3`, UI/Undo `P6` | Audit/Undo suites |
| Fog of War | MVP | `P5` | Projection allowlist tests |
| UX-01..06 | MVP | `P0/P7` | Device matrix + GM rehearsal |
| `requirements/assets_examples` | MVP visual baseline | `P0/P7/P8` | Token review + visual regression + asset audit |
| MVC/service architecture | MVP | `P1–P6` | Architecture review/CI boundaries |
| Docker/Persistence | MVP | `P1/P8` | Fresh start/restart/restore tests |
| `NFR-DATA-01..04` | MVP | `P3–P6` | Transaction/idempotency/concurrency |
| Security requirements | MVP | `P2–P8` | Auth/upload/projection threat tests |
| Soft state transitions | MVP | `P4/P5` | Consistent history tests |
| `AC-01..08` | MVP release gate | `P2–P8` | Automated matrix above |

### Post-MVP roadmap

| Release | Состав | Предварительная зависимость |
| --- | --- | --- |
| `R1.1 Combat depth` | Initiative, rounds/turns, effects, durations, equipment bonuses, drag & drop | Stable GameAction/Event model |
| `R1.2 Table convenience` | QR join, manual snapshots, export/import, PWA | Stable networking and backup format |
| `R1.3 Rule automation` | Boss phases, resource bars, rule presets, GM command palette | Versioned campaign rules/effect engine |
| `R2` | Решается по данным реальных сессий; map/VTT scope не подразумевается | Telemetry-free user feedback and backlog review |

### Решения, требующие явного подтверждения на P0

- Подходит ли `B-lite` с отдельными `ATTACK` и `DAMAGE` действиями реальному сценарию партии.
- Должен ли `STATUS_ONLY` входить в MVP вместе с `EXACT/BAR_ONLY/HIDDEN`.
- Достаточен ли planning envelope 1 GM + 12 players или нужен больший LAN stress target.
- Нужна ли equip/unequip state в MVP до появления автоматических equipment bonuses.
- Какой максимальный размер raster icon принять по умолчанию и нужны ли avatars для players наравне с items/enemies.
- Доступен ли GM bootstrap code через `docker compose logs app` целевой аудитории или требуется отдельный локальный setup screen.

Изменение этих пунктов в `P0` не считается scope creep. После начала соответствующего vertical slice изменение проходит через ADR, обновление контрактов, acceptance criteria и оценки.

### Артефакты, которые должны появиться вслед за планом

1. `docs/decisions/001-modular-monolith.md`
2. `docs/decisions/002-http-commands-websocket-updates.md`
3. `docs/decisions/003-projections-and-visibility.md`
4. `docs/decisions/004-audit-and-undo.md`
5. `packages/contracts` с command, DTO, event и error schemas
6. Initial Drizzle schema и migration diagram, уточняющие концептуальные ER-модели
7. Permission decision table как executable unit-test fixture
8. Playwright multi-context harness для одного GM и нескольких players
9. `README.md` с quick start и `docs/runbook.md` с backup/recovery/troubleshooting
10. `apps/web/src/styles/tokens.css`, original UI asset set и `ATTRIBUTIONS.md`

---

_Статус: proposed baseline · Следующий контрольный пункт: завершение P0 и фиксация ADR_

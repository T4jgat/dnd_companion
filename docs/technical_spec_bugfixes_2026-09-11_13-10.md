# Technical specification: multiplayer interactions and inventory fixes

_Based on the [September 11, 2026, 13:10 bug report](./bug_reports/bug_report_2026-09-11_13-10.md) · Status: ready for implementation · Scope: server, web, contracts, and tests_

---

## 📋 Purpose and scope

Resolve `BUG-01` through `BUG-07`, consolidate target authorization into one server-side policy, and make the UI match the actions the server permits. Players must be able to heal allies, attack visible enemies, use items only against valid targets, and avoid controls that are guaranteed to fail.

### Included

- A single `role × source × intent × target` authorization matrix
- Direct and item-based ally healing
- Mandatory target selection for damaging items
- Server-side denial of Player healing against encounter entities
- Player actor restriction to the assigned character
- Item-use target picker and GM inventory grouping
- Safe handling of missing or malformed item effects
- Atomic mutation, idempotency, audit, real-time updates, and regression tests

### Excluded

- Player-to-player item transfers
- Area-of-effect and multi-target actions
- Persistent status effects or a complete `BUFF` engine
- Inventory drag and drop
- A PvP settings UI; `campaign.rules.allowPlayerVsPlayerDamage` defaults to `false`

| Work package | Bugs | Priority | Release blocker |
| --- | --- | --- | --- |
| **WP-1 Target policy** | `BUG-01`, `BUG-03`, `BUG-04` | P0 | Yes |
| **WP-2 Item execution** | `BUG-02`, `BUG-06` | P0 | Yes |
| **WP-3 Action UI** | `BUG-04`, `BUG-05` | P1 | Yes |
| **WP-4 Inventory UX** | `BUG-02`, `BUG-07` | P1 | Yes |
| **WP-5 Regression suite** | All | P0 | Yes |

## 🎯 Normative behavior

### Definitions

| Term | Definition |
| --- | --- |
| **Actor** | Character or encounter entity on whose behalf an action runs |
| **Owner character** | Current Player's assigned `currentUser.characterId` |
| **Ally** | Another character in the same campaign and current session projection |
| **Visible target** | Encounter entity that is neither `HIDDEN` nor `REMOVED` |
| **Effect intent** | Server-derived `HEAL`, `DAMAGE`, `BUFF`, or `NONE` value |

### Player authorization matrix

| Intent | Own character | Ally | Visible enemy/boss | Hidden/removed | No target |
| --- | --- | --- | --- | --- | --- |
| Direct `HEAL` | Allow | Allow | Deny | Deny | Deny |
| Direct `DAMAGE` | Allow | Deny unless PvP enabled | Allow | Deny | Deny |
| `ATTACK` | Follow PvP rule | Follow PvP rule | Allow | Deny | Roll-only action |
| `HEAL` item | Allow | Allow | Deny | Deny | Owner fallback |
| `DAMAGE` item | Deny by default | Deny by default | Allow | Deny | Deny before consume |
| `BUFF` item | Allow | Allow | Deny | Deny | Owner fallback |
| `NONE` item | N/A | N/A | N/A | N/A | Allow after confirmation |

GM may use compatible targets inside the current session/campaign, including healing an encounter entity. Missing, removed, and cross-session targets remain invalid.

### Invariants

1. Player always acts as the assigned character; UI filtering is not a security boundary.
2. Player uses only item instances owned by the assigned character.
3. Character targets belong to the current session's campaign; encounter targets belong to the current session.
4. Player cannot target `HIDDEN` or `REMOVED` encounter entities.
5. A `DAMAGE` item never falls back to its owner.
6. Template, effect, actor, and target validation completes before `consumeItemAtomic`.
7. Rejection changes no quantity, HP, status, action, event, or `stateVersion`.
8. Success atomically consumes the item, applies the effect, creates action/event, and increments the version once.
9. The same `(sessionId, clientCommandId)` returns the stored result without another effect.

## ⚙️ Target architecture

```mermaid
flowchart TB
    accTitle: Safe Item Use Pipeline
    accDescr: Item ownership, effect intent, and target policy are validated before the transaction consumes inventory and applies an effect

    request([🌐 Item request]) --> auth[🔐 Authenticate]
    auth --> load[💾 Load session item template]
    load --> normalize[⚙️ Normalize intent]
    normalize --> allowed{🔍 Target allowed?}
    allowed -->|No| reject[⚠️ Stable 4xx]
    allowed -->|Yes| lock[🔐 Lock rows]
    lock --> consume[📦 Consume atomically]
    consume --> effect[⚙️ Effect action event version]
    effect --> publish([✅ Commit and publish])

    classDef process fill:#dbeafe,stroke:#2563eb,stroke-width:2px,color:#1e3a5f
    classDef decision fill:#fef9c3,stroke:#ca8a04,stroke-width:2px,color:#713f12
    classDef danger fill:#fee2e2,stroke:#dc2626,stroke-width:2px,color:#7f1d1d
    classDef success fill:#dcfce7,stroke:#16a34a,stroke-width:2px,color:#14532d
    class auth,load,normalize,lock,consume,effect process
    class allowed decision
    class reject danger
    class publish success
```

### Layer responsibilities

| Layer | Responsibility | Must not do |
| --- | --- | --- |
| Contracts | Command shapes and typed intents/errors | Authorize targets |
| Controller | Auth, scope, idempotency, transaction, HTTP mapping | Infer intent with ad hoc ternaries |
| `PermissionService` | Actor and target policy | Mutate HP or inventory |
| `InventoryService` | Item validation, target resolution, consume, effect | Trust client-provided intent |
| Projection | Role-safe item DTO and GM owner metadata | Expose foreign metadata to Player |
| React | Valid actor/target controls | Replace server authorization |

Replace the free-form target check with a typed input returning a discriminated `ResolvedTarget` union (`CHARACTER`, `ENCOUNTER_ENTITY`, or `NONE`). The authorized entity must be reused by the domain service to avoid a second inconsistent lookup.

## 🔧 Work package requirements

### WP-1: centralized target policy

Affected files: [`PermissionService.ts`](../apps/server/src/application/services/PermissionService.ts), [`ActionController.ts`](../apps/server/src/controllers/ActionController.ts), [`ItemController.ts`](../apps/server/src/controllers/ItemController.ts).

1. Split the combined `DAMAGE`/`HEAL` branch into explicit intents.
2. Allow `HEAL` for self and allies in the campaign.
3. Deny Player `HEAL` against every encounter entity.
4. Deny Player `DAMAGE` against allies unless the PvP rule is `true`.
5. Permit attack/damage only against visible encounter targets in the session.
6. Validate Player actor ownership before target policy.
7. Preserve GM authority only inside session/campaign scope.

Acceptance: ally heal returns `200`; ally damage with default rules returns `403`; Player enemy heal returns `403`; GM enemy heal returns `200`; hidden and cross-scope targets return `403` without mutations.

### WP-2: safe item execution

Affected files: [`ItemController.ts`](../apps/server/src/controllers/ItemController.ts), [`InventoryService.ts`](../apps/server/src/application/services/InventoryService.ts), and [`index.ts`](../packages/contracts/src/index.ts).

1. Return `404 ITEM_TEMPLATE_NOT_FOUND` for a missing template.
2. Runtime-validate `template.effect`; remove `template?.effect.effectType`.
3. Normalize intent once and pass it to the policy.
4. Return `422 ITEM_TARGET_REQUIRED` for targetless `DAMAGE` before consumption.
5. Use owner fallback for targetless `HEAL` and `BUFF`; do not model `BUFF` as fake healing.
6. Skip HP target policy for `NONE`.
7. Validate target before `consumeItemAtomic`.
8. Keep validation, conditional consume, effect, action, event, and version in one transaction.
9. Record effect, target, actual delta, and remaining quantity in `changeSet`; record Undo data in `inverseSet`.

| HTTP | Code | Condition |
| ---: | --- | --- |
| `404` | `ITEM_TEMPLATE_NOT_FOUND` | Missing template |
| `409` | `ITEM_ALREADY_CONSUMED` | Conditional consume failed |
| `409` | `ITEM_TEMPLATE_INVALID` | Stored effect is malformed |
| `422` | `ITEM_TARGET_REQUIRED` | Damage item has no target |
| `422` | `ITEM_TARGET_NOT_ALLOWED` | Intent and target are incompatible |
| `403` | `ACTION_FORBIDDEN` | Ownership, session, or role failed |

Acceptance: targetless acid causes `422` with unchanged item/HP; acid damages a visible enemy; potion heals an ally; Player cannot heal an enemy; malformed effects never cause `500`; concurrent final-item requests produce one success and one `409`.

### WP-3: action UI

Affected files: [`CharacterCard.tsx`](../apps/web/src/components/CharacterCard.tsx), [`EnemyCard.tsx`](../apps/web/src/components/EnemyCard.tsx), [`BossCard.tsx`](../apps/web/src/components/BossCard.tsx), and [`ActionModal.tsx`](../apps/web/src/components/ActionModal.tsx).

1. Show Roll on a character only for `isGm || character.isOwner`.
2. Render Player actor as static/disabled assigned-character text with no foreign IDs.
3. Preserve the GM actor picker.
4. Filter targets: Player `HEAL` → party; Player `DAMAGE`/`ATTACK` → visible encounter; GM → compatible scoped entities.
5. Hide enemy/boss `+HP` from Player.
6. Reset stale actor/target values when modal context changes.
7. Disable submit and show inline validation if a required target is absent.
8. Preserve keyboard navigation, focus trapping, Escape, and accessible labels.

### WP-4: item picker and GM inventory

Affected files: [`InventoryDock.tsx`](../apps/web/src/components/InventoryDock.tsx), new `ItemUseModal.tsx`, [`GameContext.tsx`](../apps/web/src/context/GameContext.tsx), [`ProjectionService.ts`](../apps/server/src/application/services/ProjectionService.ts), and contracts.

1. Open `ItemUseModal` instead of calling `useItem(item.id)` directly.
2. `HEAL` lists self/allies and defaults to self; `DAMAGE` lists visible enemies with no default; `BUFF` lists party; `NONE` asks for confirmation.
3. Pass selected `targetEntityId` to `GameContext.useItem`.
4. Prevent duplicate submission and refresh authoritative state after success or `409`.
5. Add GM-only `ownerCharacterName?: string` to `ItemInstanceProjection`.
6. Group GM inventory by owner and show an owner badge on every item.
7. Ensure no horizontal overflow at `375px`.

### WP-5: regression suite

Affected files: [`multiplayer_interactions.test.ts`](../apps/server/test/multiplayer_interactions.test.ts), [`security-regression.test.ts`](../apps/server/test/security-regression.test.ts), and [`full-flow.spec.ts`](../apps/web/e2e/full-flow.spec.ts).

Replace diagnostic `console.log` statements in `TEST-3` through `TEST-8` with assertions. A test that merely prints defective behavior must not pass.

| ID | Scenario | Expected result |
| --- | --- | --- |
| `MP-01` | Heal item: Player 1 → Player 2 | `200`, HP +5, quantity −1 |
| `MP-02` | Direct HEAL: Player 1 → Player 2 | `200`, HP increases |
| `MP-03` | Direct DAMAGE: Player 1 → Player 2, PvP off | `403`, no mutations |
| `MP-04` | Direct HEAL: Player → enemy/boss | `403`, no mutations |
| `MP-05` | Damage item without target | `422`, item and owner HP unchanged |
| `MP-06` | Damage item → visible enemy | `200`, enemy HP decreases |
| `MP-07` | Damage item → hidden enemy | `403`, item not consumed |
| `MP-08` | Player acts as another character | `403`, no action/event/version |
| `MP-09` | Player uses another character's item | `403`, quantity unchanged |
| `MP-10` | Malformed item effect | Stable `409`, never `500` |
| `MP-11` | Concurrent final-item use | One `200`, one `409` |
| `MP-12` | Duplicate command ID | One effect/action/event/version |

Browser E2E must use one GM and two independent Player contexts, verify hidden controls, heal Player 2 with Player 1's item, require an enemy target for damage, observe live updates, verify GM inventory grouping, and repeat the picker flow at `375 × 812`.

## 🌐 Contracts and compatibility

`POST /api/items/use` remains backward compatible; `targetEntityId` stays optional in the transport schema because its requirement depends on the server-owned template. Domain validation makes it mandatory for `DAMAGE`.

```json
{
  "clientCommandId": "uuid",
  "sessionId": "uuid",
  "instanceId": "uuid",
  "targetEntityId": "uuid"
}
```

Success must include `actionId`, `eventId`, `stateVersion`, normalized `effectType`, `targetType`, `targetId`, actual `hpDelta`, and `remainingQuantity`.

Add `ownerCharacterName?: string` to `ItemInstanceProjection` for GM only. A negative serialization test must prove that Player inventory never exposes another owner's name. An absent `campaign.rules.allowPlayerVsPlayerDamage` equals `false`; bootstrap and seed must write the explicit default.

## 💾 Transactions, audit, and real-time

The item-use transaction includes session lock, idempotency lookup, fresh item/template reads, actor/target validation, conditional consume, effect mutation, action, event, and one version increment. Socket.IO broadcast occurs only after commit; every pre-commit error rolls everything back.

Internal `item.used.changeSet` retains exact IDs and deltas needed for Undo. Player event projection must omit exact HP for hidden entities. Undo must restore item quantity/status and the target's previous HP/status in one compensating transaction.

## 🧪 Verification and Definition of Done

```bash
pnpm lint
pnpm typecheck
pnpm test:coverage
pnpm build
pnpm test:e2e
docker compose config --quiet
docker compose up -d --build
curl --fail http://localhost:3000/health/ready
```

- `MP-01` through `MP-12` contain assertions and pass.
- GM plus two-Player browser flow passes on desktop and mobile.
- Target-matrix branches have unit coverage and configured thresholds pass.
- PostgreSQL integration proves rollback on forbidden targets.
- Docker restart preserves inventory, HP, events, and version.
- Direct API calls cannot bypass UI restrictions.
- Player DTOs/events expose no hidden target or foreign inventory metadata.
- Lint, typecheck, build, production audit, and E2E pass.

| Bug | Complete when |
| --- | --- |
| `BUG-01` | Healing item heals an ally and consumes one unit |
| `BUG-02` | Damage item requires an enemy target and never self-damages by default |
| `BUG-03` | Direct ally healing is allowed by server policy |
| `BUG-04` | Player cannot heal encounters through UI or direct API |
| `BUG-05` | Player neither sees nor submits a foreign actor ID |
| `BUG-06` | Malformed effects return stable 4xx with no partial mutation |
| `BUG-07` | GM inventory is grouped with unambiguous owners |

## 📦 Delivery order and rollback

1. Add typed intent/resolved-target contracts and policy unit tests.
2. Refactor `PermissionService` and direct actions.
3. Rebuild item-use transaction and error mapping.
4. Extend projection DTOs with owner metadata.
5. Implement `ItemUseModal` and action-UI filtering.
6. Replace multiplayer diagnostic logs with assertions.
7. Add the GM plus two-Player Playwright flow.
8. Run regression/Docker checks and update remediation documents.

No PostgreSQL schema migration is required. The campaign rule uses existing JSONB and defaults safely when absent. Rollback to the previous image remains possible; additional event payload keys are valid JSON. Create a `pg_dump` before release and never remove production volumes.

Delivery artifacts include changed server/contracts/web files, regression assertions, new unit/component/E2E tests, updated [`remediation-plan.md`](./remediation-plan.md) and [`remediation-report.md`](./remediation-report.md), and a concise target-policy reference in [`runbook.md`](./runbook.md).

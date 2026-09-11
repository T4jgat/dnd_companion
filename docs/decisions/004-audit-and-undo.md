# ADR 004: Audit Log and Compensating Undo

## Status
Accepted

## Context
Manual dice and stat entry by players or GM at a tabletop can result in typos (e.g. entering 20 damage instead of 2). The GM needs an instant way to reverse the latest erroneous action without corrupting session history.

## Decision
- Every state mutation generates an append-only `GameEvent` record containing:
  - `changeSet`: the diff applied to affected entities.
  - `inverseSet`: the exact inverse values needed to restore prior state.
  - `reversible`: boolean flag indicating whether Undo is permitted.
- When GM invokes Undo (`POST /api/sessions/:id/undo`):
  1. The server acquires a lock on the session.
  2. Identifies the latest non-undone reversible event.
  3. Executes a compensating transaction using `inverseSet`.
  4. Appends a new `GameEvent` of type `UNDO` referencing the original event ID.
  5. Advances `stateVersion` and broadcasts the resulting snapshot.

## Consequences
- Historical integrity is preserved (no hard delete from the audit log).
- Safe, atomic recovery with full traceability across all connected devices.

# ADR 003: Projections and Visibility (Fog of War)

## Status
Accepted

## Context
In tabletop RPGs, Game Masters have private knowledge: secret enemy stats, true HP of monsters, hidden master notes, undiscovered item properties, and GM notes. Clients must not receive raw GM-only data over the network.

## Decision
- State snapshots and WebSocket events pass through a server-side `ProjectionService`.
- Projections:
  1. `GM Projection`: complete access to all attributes, notes, exact HP, and templates.
  2. `Owner Projection`: player sees their own character, inventory, and notes.
  3. `Party/Player Projection`: players see public stats of allies and enemies filtered by `hpVisibilityMode`:
     - `EXACT`: currentHp and maxHp numbers provided.
     - `BAR_ONLY`: calculated health percentage without absolute values.
     - `STATUS_ONLY`: semantic label (`HEALTHY`, `WOUNDED`, `CRITICAL`, `DEFEATED`).
     - `HIDDEN`: no health data exposed.
  4. Undiscovered templates and master notes are strictly stripped before serialization.

## Consequences
- No private data leakage into browser DevTools or Network inspector.
- Guarantees Fog of War integrity by design.

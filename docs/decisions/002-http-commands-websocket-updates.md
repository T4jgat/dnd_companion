# ADR 002: HTTP Commands and WebSocket Updates

## Status
Accepted

## Context
Clients must perform actions (dice roll input, damage, healing, item grant/use) with strong consistency, idempotency, and immediate feedback across all participant browsers.

## Decision
- State-changing mutations are sent over HTTP POST/PATCH with a unique `clientCommandId` (idempotency key).
- The server validates input using shared Zod schemas, executes domain business logic inside a PostgreSQL transaction, commits durable changes, and increments monotonic `stateVersion`.
- Only AFTER transaction commit, the server broadcasts projected real-time event envelopes to connected clients via Socket.IO.
- Reconnection always queries `GET /api/sessions/:id/state` for an authoritative snapshot.

## Consequences
- Prevents race conditions and phantom updates.
- Clear error reporting on HTTP responses (400, 401, 403, 409, 422).
- Zero reliance on event replay alone during reconnect.

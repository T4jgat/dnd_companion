# ADR 001: Modular Monolith Architecture

## Status
Accepted

## Context
D&D Companion requires synchronous real-time coordination for a local table RPG session (1 Game Master + up to 12 players). The system must run on a local host via Docker Compose with zero external cloud dependencies.

## Decision
Build as a modular monolith in TypeScript running within a single Node.js process alongside a PostgreSQL database container.
- Domain logic is isolated in pure domain services (Dice, Combat, Inventory, Fog of War, Undo).
- Persistence is handled via PostgreSQL transactions and Drizzle ORM.
- Web frontend is built with React and Vite, compiled to static assets served by the Node.js Express server in production.
- All client-server communication stays same-origin.

## Consequences
- Single deployable image, no microservices overhead, no distributed transactions or Kafka/Redis required for MVP.
- Simplifies local networking on LAN (bind to `0.0.0.0:3000`).

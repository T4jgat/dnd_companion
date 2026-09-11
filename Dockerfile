FROM node:22-alpine AS builder

WORKDIR /app

# Enable pnpm
RUN npm install -g pnpm@12.3.4

# Copy workspace configs
COPY pnpm-workspace.yaml pnpm-lock.yaml package.json .npmrc tsconfig.base.json ./
COPY packages/contracts/package.json packages/contracts/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/

# Install dependencies
RUN pnpm install --frozen-lockfile || pnpm install
RUN pnpm approve-builds --all

# Copy source code
COPY packages/contracts/ packages/contracts/
COPY apps/server/ apps/server/
COPY apps/web/ apps/web/

# Build all packages (contracts, web client into server/public, server)
RUN pnpm --filter "@dnd/contracts" build
RUN pnpm --filter "@dnd/web" build
RUN pnpm --filter "@dnd/server" build

# Runtime stage
FROM node:22-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0

RUN npm install -g pnpm@12.3.4

COPY --from=builder /app/package.json /app/pnpm-workspace.yaml /app/tsconfig.base.json ./
COPY --from=builder /app/packages/contracts/package.json /app/packages/contracts/
COPY --from=builder /app/packages/contracts/dist /app/packages/contracts/dist
COPY --from=builder /app/apps/server/package.json /app/apps/server/
COPY --from=builder /app/apps/server/dist /app/apps/server/dist
COPY --from=builder /app/apps/server/public /app/apps/server/public
COPY --from=builder /app/node_modules /app/node_modules
COPY --from=builder /app/apps/server/node_modules /app/apps/server/node_modules
COPY --from=builder /app/packages/contracts/node_modules /app/packages/contracts/node_modules

# Ensure uploads directory exists
RUN mkdir -p /app/uploads

EXPOSE 3000

CMD ["sh", "-c", "node apps/server/dist/infrastructure/db/migrate.js && exec node apps/server/dist/index.js"]

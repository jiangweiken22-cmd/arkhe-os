# syntax=docker/dockerfile:1
FROM node:22-slim AS builder

WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/shared-contracts/package.json packages/shared-contracts/
COPY packages/i18n-locales/package.json packages/i18n-locales/
COPY packages/core-engine/package.json packages/core-engine/
COPY packages/seat-runtime/package.json packages/seat-runtime/
COPY apps/server/package.json apps/server/
COPY apps/mcp/package.json apps/mcp/
COPY apps/workbench/package.json apps/workbench/

RUN npm ci

COPY packages ./packages
COPY apps ./apps
COPY fixtures ./fixtures

RUN npm run build

FROM node:22-slim AS runtime

WORKDIR /app
ENV NODE_ENV=production
ENV ARKHE_PORT=8787
ENV ARKHE_NO_OPEN=1

COPY --from=builder /app/package.json /app/package-lock.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared-contracts/package.json ./packages/shared-contracts/
COPY --from=builder /app/packages/shared-contracts/dist ./packages/shared-contracts/dist
COPY --from=builder /app/packages/i18n-locales/package.json ./packages/i18n-locales/
COPY --from=builder /app/packages/i18n-locales/dist ./packages/i18n-locales/dist
COPY --from=builder /app/packages/core-engine/package.json ./packages/core-engine/
COPY --from=builder /app/packages/core-engine/dist ./packages/core-engine/dist
COPY --from=builder /app/packages/seat-runtime/package.json ./packages/seat-runtime/
COPY --from=builder /app/packages/seat-runtime/dist ./packages/seat-runtime/dist
COPY --from=builder /app/apps/server/package.json ./apps/server/
COPY --from=builder /app/apps/server/dist ./apps/server/dist
COPY --from=builder /app/apps/workbench/dist ./apps/workbench/dist
COPY --from=builder /app/fixtures ./fixtures

RUN mkdir -p /app/.arkhe && chown -R node:node /app/.arkhe

USER node
VOLUME ["/app/.arkhe"]
EXPOSE 8787

CMD ["node", "apps/server/dist/server.js"]

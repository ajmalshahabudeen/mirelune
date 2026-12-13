FROM oven/bun:1.3.14-alpine AS bun-bin

FROM node:22-alpine AS base
RUN apk add --no-cache libc6-compat
COPY --from=bun-bin /usr/local/bin/bun /usr/local/bin/bun
COPY --from=bun-bin /usr/local/bin/bunx /usr/local/bin/bunx
WORKDIR /app

FROM base AS deps
COPY package.json bun.lock turbo.json tsconfig.json ./
COPY packages ./packages
COPY apps/admin/package.json ./apps/admin/package.json
COPY apps/web/package.json ./apps/web/package.json
COPY apps/mirelune-desktop/package.json ./apps/mirelune-desktop/package.json
COPY apps/mirelune/package.json ./apps/mirelune/package.json
RUN bun install --frozen-lockfile || bun install --no-save

FROM deps AS builder
COPY apps/admin ./apps/admin
ENV NEXT_TELEMETRY_DISABLED=1
RUN cd packages/db && bun run db:generate && cd /app && bun run build --filter=admin

FROM node:22-alpine AS runner
RUN apk add --no-cache libc6-compat
COPY --from=bun-bin /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /app

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=38466 \
    HOSTNAME=0.0.0.0

RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs

COPY --from=builder --chown=nextjs:nodejs /app/apps/admin/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/apps/admin/.next/static ./apps/admin/.next/static
COPY --from=builder --chown=nextjs:nodejs /app/apps/admin/public ./apps/admin/public

USER nextjs
EXPOSE 38466

CMD ["node", "apps/admin/server.js"]

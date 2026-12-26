# syntax=docker/dockerfile:1

FROM node:24-alpine AS base
WORKDIR /app

# Stage 1: install dependencies
FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci

# Stage 2: build Next.js standalone bundle
FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .

ENV NEXT_TELEMETRY_DISABLED=1
# Placeholder env inline agar Next build tidak gagal validasi modul dan tidak tersimpan di layer/ARG
RUN DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:55322/postgres \
  NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:55321 \
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=dummy-publishable-key \
  SUPABASE_SECRET_KEY=dummy-secret-key \
  MIDTRANS_SERVER_KEY=dummy-midtrans-server-key \
  NEXT_PUBLIC_MIDTRANS_CLIENT_KEY=dummy-midtrans-client-key \
  MIDTRANS_SIGNATURE_SECRET_KEY=dummy-midtrans-signature-secret \
  APP_URL=http://localhost:3000 \
  npm run build

# Stage 3: minimal non-root production runner
FROM base AS runner
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

RUN addgroup --system --gid 1001 nodejs && adduser --system --uid 1001 nextjs

COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

USER nextjs
EXPOSE 3000

CMD ["node", "server.js"]

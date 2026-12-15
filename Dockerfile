FROM node:24-bookworm-slim AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS dependencies
COPY package.json package-lock.json ./
RUN npm ci

FROM base AS builder
COPY --from=dependencies /app/node_modules ./node_modules
COPY . .
ENV SFI_DEPLOYMENT_TARGET=container
RUN npm run build

FROM base AS runner
ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
RUN groupadd --system --gid 1001 sfi && useradd --system --uid 1001 --gid sfi sfi
COPY --from=builder --chown=sfi:sfi /app/public ./public
COPY --from=builder --chown=sfi:sfi /app/.next/standalone ./
COPY --from=builder --chown=sfi:sfi /app/.next/static ./.next/static
USER sfi
EXPOSE 3000
CMD ["node", "server.js"]

# Single build graph for web / worker, selected with --build-arg SERVICE.
# The app services are optional locally: `docker compose --profile apps up --build`.
FROM node:22-bookworm-slim AS build
ARG SERVICE=web
ARG NEXT_PUBLIC_API_BASE_URL=/api/v1
ENV NEXT_PUBLIC_API_BASE_URL=$NEXT_PUBLIC_API_BASE_URL
RUN corepack enable \
  && apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates python3 make g++ \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./
COPY packages ./packages
COPY apps ./apps
RUN pnpm install --frozen-lockfile --store-dir /pnpm/store
RUN pnpm --filter @postroom/database generate \
  && pnpm --filter @postroom/shared build \
  && pnpm --filter @postroom/database build \
  && pnpm --filter @postroom/integrations build
RUN if [ "$SERVICE" = "worker" ]; then pnpm --filter @postroom/worker build; \
    else pnpm --filter @postroom/web build; fi

FROM node:22-bookworm-slim AS runtime
RUN corepack enable \
  && apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app /app
ARG SERVICE=web
ENV SERVICE=$SERVICE
EXPOSE 3100
CMD ["sh", "-c", "if [ \"$SERVICE\" = \"worker\" ]; then node apps/worker/dist/main.js; else pnpm --filter @postroom/web start; fi"]

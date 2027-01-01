# syntax=docker/dockerfile:1

FROM node:26.15.1-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS build

WORKDIR /app

RUN npm install --global --ignore-scripts pnpm@11.28.4

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY admin/package.json admin/package.json
COPY packages/provider-plugin-contract/package.json packages/provider-plugin-contract/package.json
RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm provider:compile -- --output worker/generated/provider-snapshot.json \
  && pnpm --dir admin build

FROM node:26.15.1-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS runtime

# workerd's platform verifier needs the system root store in the slim image.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates \
  && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
  WRANGLER_SEND_METRICS=false

WORKDIR /app

RUN mkdir -p /data \
  && chown node:node /app /data

COPY --from=build --chown=node:node /app /app

USER node

EXPOSE 8787
VOLUME ["/data"]

ENTRYPOINT ["node", "deploy/self-host/entrypoint.mjs"]

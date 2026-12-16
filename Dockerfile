# syntax=docker/dockerfile:1.7
# Production image for the event site and its worker (same image, different command).
# Built for linux/arm64 by GitHub Actions; see .github/workflows/ci-cd.yml.

ARG NODE_IMAGE=node:22-bookworm-slim

# Prisma picks its engine by the OpenSSL it finds, so every stage has it.
FROM ${NODE_IMAGE} AS base
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates tini \
 && rm -rf /var/lib/apt/lists/*

# ── Build: full install, Prisma client, Next production build ──
FROM base AS build
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
RUN npm ci --no-audit --no-fund
COPY . .
# db.ts builds its connection pool at import time. Nothing connects during the build.
ENV NEXT_TELEMETRY_DISABLED=1 \
    DATABASE_URL=postgresql://build:build@127.0.0.1:5432/build
RUN npm run build && rm -rf .next/cache

# ── Runtime dependencies only ──
FROM base AS prod-deps
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
# The speech engine ships builds for every system. Keep the one this image runs on.
RUN cd node_modules/onnxruntime-node/bin/napi-v* && rm -rf darwin win32 && cd linux \
 && find . -mindepth 1 -maxdepth 1 ! -name "$(node -p process.arch)" -exec rm -rf {} +

# ── Speech model for the doll's voice (Kokoro, Apache-2.0). Same file as scripts/voice-model.ts ──
FROM base AS voice
ADD --checksum=sha256:fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478 \
    https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231/onnx/model_quantized.onnx /kokoro.onnx

# ── Runtime ──
FROM base AS runtime
RUN mkdir -p /data/storage /app/voice && chown node:node /data/storage /app/voice
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    STORAGE_DRIVER=local \
    LOCAL_STORAGE_DIR=/data/storage \
    VOICE_MODEL=/app/voice/kokoro.onnx

COPY --from=voice --chown=node:node --chmod=644 /kokoro.onnx ./voice/kokoro.onnx
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/.next ./.next
COPY --from=build --chown=node:node /app/src/generated ./src/generated
COPY --chown=node:node package.json package-lock.json next.config.ts tsconfig.json prisma.config.ts ./
COPY --chown=node:node prisma ./prisma
COPY --chown=node:node public ./public
COPY --chown=node:node assets ./assets
COPY --chown=node:node src ./src
COPY --chown=node:node worker ./worker
COPY --chown=node:node scripts ./scripts
# Fails the build, not the live site, if speech does not work on this processor.
RUN node worker/speak.mjs --check \
 && DATABASE_URL=postgresql://build:build@127.0.0.1:5432/build node node_modules/tsx/dist/cli.mjs scripts/voice-starter.ts

ARG APP_VERSION=dev
ENV APP_VERSION=${APP_VERSION}
USER node
EXPOSE 3000
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "node_modules/next/dist/bin/next", "start", "-H", "0.0.0.0", "-p", "3000"]

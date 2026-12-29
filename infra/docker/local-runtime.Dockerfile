# Multi-stage Dockerfile for Dabang Local Runtime (019)
# Targets:
#   - core:     Lightweight Bun runtime + Studio SPA + portable Wasm image & Ollama bridge
#   - media-ai: Batteries-included runtime with Debian FFmpeg (GPL-2.0+) + whisper-cli (MIT);
#               Whisper GGML models are NOT baked in (OQ-002) — mount /models.

FROM oven/bun:1.3.5-debian AS builder
WORKDIR /app

COPY package.json bun.lock tsconfig.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/app/package.json apps/app/package.json
COPY apps/email/package.json apps/email/package.json
COPY apps/local-runtime/package.json apps/local-runtime/package.json
COPY apps/studio/package.json apps/studio/package.json
COPY apps/web/package.json apps/web/package.json
COPY db/package.json db/package.json
COPY scripts/package.json scripts/package.json
COPY packages/core/package.json packages/core/package.json
COPY packages/i18n/package.json packages/i18n/package.json
COPY packages/image-core/package.json packages/image-core/package.json
COPY packages/kit-image/package.json packages/kit-image/package.json
COPY packages/kit-pdf/package.json packages/kit-pdf/package.json
COPY packages/local-engines/package.json packages/local-engines/package.json
COPY packages/model-core/package.json packages/model-core/package.json
COPY packages/plugin-sdk/package.json packages/plugin-sdk/package.json
COPY packages/segment-core/package.json packages/segment-core/package.json
COPY packages/typescript-config/package.json packages/typescript-config/package.json
COPY packages/ui/package.json packages/ui/package.json
COPY packages/video-core/package.json packages/video-core/package.json
COPY packages/watermark-core/package.json packages/watermark-core/package.json
COPY packages/workflow-core/package.json packages/workflow-core/package.json
COPY packages/ws-protocol/package.json packages/ws-protocol/package.json
COPY plugins/background-remover/package.json plugins/background-remover/package.json
COPY plugins/image-adjust/package.json plugins/image-adjust/package.json
COPY plugins/image-convert/package.json plugins/image-convert/package.json
COPY plugins/image-mosaic/package.json plugins/image-mosaic/package.json
COPY plugins/image-optimize/package.json plugins/image-optimize/package.json
COPY plugins/image-privacy/package.json plugins/image-privacy/package.json
COPY plugins/image-resize/package.json plugins/image-resize/package.json
COPY plugins/image-watermark/package.json plugins/image-watermark/package.json
COPY plugins/pdf-toolkit/package.json plugins/pdf-toolkit/package.json
COPY plugins/video-compress/package.json plugins/video-compress/package.json
COPY plugins/video-resize/package.json plugins/video-resize/package.json

RUN bun install --frozen-lockfile --ignore-scripts

COPY packages ./packages
COPY plugins ./plugins
COPY apps/studio ./apps/studio
COPY apps/local-runtime ./apps/local-runtime

ARG VITE_PRO_MODE=prod
ARG VITE_PRO_PUBLIC_JWKS='{"keys":[{"kty":"EC","crv":"P-256","x":"peMaoI7OjFhv1Rkmyu9WQibyC2otXRC2hztY-KBoQFo","y":"OcY1rSMArXDKK_kYLWxQAnLEa7srX7txBbecnkwHPWE","kid":"pro-prod-1"}]}'
RUN VITE_PRO_MODE="${VITE_PRO_MODE}" VITE_PRO_PUBLIC_JWKS="${VITE_PRO_PUBLIC_JWKS}" bun --cwd apps/studio build

# --- Whisper.cpp builder (MIT) for media-ai target ---
FROM debian:bookworm-slim AS whisper-builder
RUN apt-get update && apt-get install -y --no-install-recommends \
      build-essential cmake git ca-certificates \
    && rm -rf /var/lib/apt/lists/*
ARG WHISPER_CPP_REF=v1.7.4
RUN git clone --depth 1 --branch "${WHISPER_CPP_REF}" https://github.com/ggml-org/whisper.cpp.git /src/whisper.cpp \
    && cmake -S /src/whisper.cpp -B /src/whisper.cpp/build -DBUILD_SHARED_LIBS=OFF -DWHISPER_BUILD_EXAMPLES=ON \
    && cmake --build /src/whisper.cpp/build --target whisper-cli -j"$(nproc)"

# --- Target 1: core (slim) ---
FROM oven/bun:1.3.5-debian AS core
WORKDIR /app
ENV NODE_ENV=production \
    DABANG_HOME=/config \
    DABANG_MODELS_DIR=/models \
    DABANG_WORKSPACE_DIR=/workspace \
    DABANG_STUDIO_DIST=/app/apps/studio/dist \
    DABANG_HOST=0.0.0.0 \
    DABANG_PORT=4173

COPY --from=builder --chown=bun:bun /app/node_modules ./node_modules
COPY --from=builder --chown=bun:bun /app/packages ./packages
COPY --from=builder --chown=bun:bun /app/plugins ./plugins
COPY --from=builder --chown=bun:bun /app/apps/studio/dist ./apps/studio/dist
COPY --from=builder --chown=bun:bun /app/apps/local-runtime ./apps/local-runtime
COPY --from=builder --chown=bun:bun /app/package.json ./package.json

RUN mkdir -p /workspace /models /config && chown -R bun:bun /workspace /models /config

USER bun
VOLUME ["/workspace", "/models", "/config"]
EXPOSE 4173
ENTRYPOINT ["bun", "run", "/app/apps/local-runtime/src/cli.ts"]
CMD ["serve", "--dir", "/workspace"]

# --- Target 2: media-ai (FFmpeg + whisper-cli; models mounted via /models) ---
FROM core AS media-ai
USER root
RUN apt-get update && apt-get install -y --no-install-recommends \
      ffmpeg ca-certificates libgomp1 \
    && rm -rf /var/lib/apt/lists/*
COPY --from=whisper-builder /src/whisper.cpp/build/bin/whisper-cli /usr/local/bin/whisper-cli
USER bun
LABEL org.opencontainers.image.title="Dabang Local Runtime (media-ai)" \
      org.opencontainers.image.licenses="MIT (runtime) + GPL-2.0+ (Debian ffmpeg) + MIT (whisper.cpp)"

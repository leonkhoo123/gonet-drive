# syntax=docker/dockerfile:1
# ====== 1. Frontend Build Stage ======
FROM node:20-alpine AS frontend-builder

WORKDIR /app

# Copy package manifests first for layer caching
COPY frontend/package.json frontend/package-lock.json* ./

# Cache npm downloads across builds
RUN --mount=type=cache,target=/root/.npm npm ci

# Copy frontend source last (changes most often)
COPY frontend/ ./

ENV VITE_PROFILE=prod

RUN npm run build

# ====== 2. Backend Build Stage ======
FROM golang:1.26.12-alpine3.24 AS backend-builder

RUN apk add --no-cache git gcc musl-dev vips-dev

WORKDIR /app

# GOPRIVATE tells Go this module path is private (skip proxy, go direct to git)
ENV GOPRIVATE=github.com/leonkhoo123

# Configure git to authenticate with GitHub token for private repos
ARG GITHUB_TOKEN
RUN git config --global url."https://${GITHUB_TOKEN}:x-oauth-basic@github.com/".insteadOf "https://github.com/"

# Copy go manifests first for layer caching
COPY backend/go.mod backend/go.sum ./

# Remove local replace directives so Go fetches the private modules from GitHub
# (both the core module and the adapters/gin submodule).
RUN go mod edit \
    -dropreplace github.com/leonkhoo123/gonet-auth \
    -dropreplace github.com/leonkhoo123/gonet-auth/adapters/gin

# Cache Go modules
RUN --mount=type=cache,target=/go/pkg/mod go mod download

# Reset git config (don't leak token in image layers)
RUN git config --global --unset url."https://${GITHUB_TOKEN}:x-oauth-basic@github.com/".insteadOf

# Copy source last
COPY backend/. .

# Ensure embed directory exists before copying frontend dist
RUN mkdir -p ui/dist
COPY --from=frontend-builder /app/dist ./ui/dist/

# Build with BuildKit cache for Go build cache + modules, strip debug info
RUN --mount=type=cache,target=/root/.cache/go-build \
    --mount=type=cache,target=/go/pkg/mod \
    go mod edit \
      -dropreplace github.com/leonkhoo123/gonet-auth \
      -dropreplace github.com/leonkhoo123/gonet-auth/adapters/gin && \
    CGO_ENABLED=1 GOOS=linux GOARCH=amd64 \
    go build -ldflags="-s -w" -trimpath -o server ./cmd/main.go

# ====== 3. Runtime stage ======
# Pin to the Alpine 3.24 branch so the image always picks up patched OpenSSL
# packages (libcrypto3/libssl3) instead of a stale floating "latest" digest.
FROM alpine:3.24

# Upgrade the base packages as well, so a cached/stale Alpine layer cannot keep
# an older libcrypto3/libssl3 than the one currently patched in the 3.24 repo.
RUN apk upgrade --no-cache && \
    apk add --no-cache ffmpeg vips vips-heif util-linux ca-certificates

WORKDIR /root/

COPY --from=backend-builder /app/server .

EXPOSE 8080

CMD ["./server"]

# syntax=docker/dockerfile:1

FROM node:24-alpine AS ui

WORKDIR /src

RUN npm install -g pnpm@11.10.0

COPY pnpm-lock.yaml pnpm-workspace.yaml ./
COPY ui/package.json ./ui/
COPY packages/kit/package.json ./packages/kit/
RUN --mount=type=cache,target=/root/.local/share/pnpm/store pnpm install --frozen-lockfile

COPY ui/ ./ui/
COPY packages/ ./packages/
RUN pnpm --dir ui build

FROM rust:1.100-bookworm AS build

WORKDIR /src

COPY . .
COPY --from=ui /src/ui/dist ./ui/dist

RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/src/target \
    cargo build --release && cp target/release/denrei /denrei

RUN mkdir -p /storage/app/private

FROM gcr.io/distroless/cc-debian12:nonroot

COPY --from=build /denrei /denrei
COPY --from=build --chown=nonroot:nonroot /storage /home/nonroot/storage
COPY --chown=nonroot:nonroot resources/views /home/nonroot/resources/views

USER nonroot:nonroot

EXPOSE 8040

ENTRYPOINT ["/denrei"]
CMD ["serve", "--host", "0.0.0.0", "--port", "8040", "--migrate"]

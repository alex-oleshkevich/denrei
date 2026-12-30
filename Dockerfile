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

# Builds of different commits share target. Cargo compares file times, so without the lock and the touch it can reuse another commit's binary.
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/src/target,sharing=locked \
    touch build.rs src/*.rs crates/*/src/*.rs && cargo build --release && cp target/release/denrei /denrei

RUN mkdir -p /storage/app/private

FROM 1password/op:2.44.0@sha256:c10e5bcacebcfe076103a1346db6844b40951ddefb6c9c74b0f54ef7c0892a53 AS onepassword

FROM gcr.io/distroless/cc-debian12:nonroot

COPY --from=onepassword /usr/local/bin/op /usr/local/bin/op
# op must write its config, and the deployed containers can write only to /tmp.
ENV OP_CONFIG_DIR=/tmp/op
COPY --from=build /denrei /denrei
COPY --from=build --chown=nonroot:nonroot /storage /home/nonroot/storage
COPY --chown=nonroot:nonroot resources/views /home/nonroot/resources/views

USER nonroot:nonroot

EXPOSE 8040

ENTRYPOINT ["/denrei"]
CMD ["serve", "--host", "0.0.0.0", "--port", "8040", "--migrate"]

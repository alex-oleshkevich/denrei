#!/usr/bin/env bash
# Runs the whole dev stack: the server on :8040, the queue worker, the scheduler, and Vite with hot reload on :5173.
# The browser opens :5173; Vite forwards /api and /up to the server, so cookies stay on one origin.
# `laravel dev` is not used: the installed CLI (0.5.0) runs `npm run dev` from a root package.json, not the
# documented dev:server, dev:queue and dev:vite scripts, and the SPA lives in ui/.
set -euo pipefail

cd "$(dirname "$0")/.."

# The browser's origin is Vite's, so Clerk's `azp` claim and the links in reset emails must name it.
export APP_URL=http://localhost:5173

# Stop all of them when any one exits or the script is interrupted.
trap 'trap - EXIT INT TERM; kill 0' EXIT INT TERM

cargo run -- serve &
cargo run -- queue:work --queue=default,webhooks &
cargo run -- queue:work --queue=assistant --concurrency=4 &
cargo run -- schedule:work &
pnpm --dir ui dev &

# Exit as soon as one of them stops, so a crash is not hidden behind the healthy ones.
wait -n

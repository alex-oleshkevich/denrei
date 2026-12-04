#!/usr/bin/env bash
# Interaction-speed stories (the `perf` tag), one at a time on production React, which is what users run.
# NODE_ENV=production makes Vite serve React's production build to the browser.
set -euo pipefail

cd "$(dirname "$0")/../ui"

NODE_ENV=production pnpm exec vitest run --project perf "$@"

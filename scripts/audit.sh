#!/usr/bin/env bash
# Checks the Rust and the UI dependencies against the public advisory databases.
set -euo pipefail

cd "$(dirname "$0")/.."

cargo audit
pnpm --dir ui audit

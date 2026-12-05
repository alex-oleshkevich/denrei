#!/usr/bin/env bash
# Checks the Rust and the UI dependencies against the public advisory databases. Both run even when the first
# finds something, so one run reports everything.
set -euo pipefail

cd "$(dirname "$0")/.."

status=0
cargo audit || status=1
pnpm --dir ui audit || status=1

exit "$status"

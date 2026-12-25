#!/usr/bin/env bash
set -euo pipefail

# biome runs in ui/, so paths given from the repo root are made absolute.
args=()
paths=(../ui ../packages)
has_path=false
for arg in "$@"; do
  if [[ $arg == -* ]]; then
    args+=("$arg")
    continue
  fi
  $has_path || paths=()
  has_path=true
  paths+=("$(realpath -m -- "$arg")")
done

exec pnpm --dir ui exec biome check --config-path=.. --max-diagnostics=none "${args[@]}" "${paths[@]}"

#!/usr/bin/env bash
set -euo pipefail

# biome runs in ui/, so paths given from the repo root are made absolute.
args=()
paths=()
for arg in "$@"; do
  if [[ $arg == -* ]]; then
    args+=("$arg")
    continue
  fi
  paths+=("$(realpath -m -- "$arg")")
done
[[ ${#paths[@]} -gt 0 ]] || paths=(../ui ../packages)

exec pnpm --dir ui exec biome check --config-path=.. --max-diagnostics=none "${args[@]}" "${paths[@]}"

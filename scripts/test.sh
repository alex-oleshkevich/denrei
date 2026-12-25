#!/usr/bin/env bash
set -euo pipefail

scope=(--workspace)
for arg in "$@"; do
  case $arg in
    --) break ;;
    -p* | --package | --package=*) scope=() ;;
  esac
done

# compose.yaml gives Postgres 25,600 locks, and each test that rebuilds its database takes about 1,550.
export RUST_TEST_THREADS="${RUST_TEST_THREADS:-$(( $(nproc) < 12 ? $(nproc) : 12 ))}"
exec cargo test "${scope[@]}" "$@"

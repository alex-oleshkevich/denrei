#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -eq 0 ]; then
  set -- --tail 200
fi

exec uc -c "${UC_CONTEXT:-default}" logs denrei "$@"

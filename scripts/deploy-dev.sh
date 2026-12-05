#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname -- "$0")/.." || exit 1

set -a
. ./.env.dev
set +a

: "${DEPLOY_SSH:?set DEPLOY_SSH}"

if ! command -v uc >/dev/null 2>&1; then
  printf '%s\n' "uc is not installed" >&2
  exit 1
fi

# The host disk is small. Keep the newest 3 denrei images and remove older ones; a failure must not stop the deploy.
ssh -o BatchMode=yes -o ConnectTimeout=10 "$DEPLOY_SSH" '
  docker images denrei --format "{{.CreatedAt}}|{{.Tag}}" | sort -r | tail -n +4 | cut -d"|" -f2 |
    while read -r tag; do docker image rm "denrei:$tag" >/dev/null 2>&1 || true; done' || true

uc -c "${UC_CONTEXT:-default}" deploy -f deploy/compose.yaml -y --recreate "$@"

# serve does not migrate, so the new container briefly serves before the schema catches up.
uc -c "${UC_CONTEXT:-default}" exec denrei /denrei migrate --force

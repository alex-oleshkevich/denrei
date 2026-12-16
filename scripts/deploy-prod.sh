#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname -- "$0")/.." || exit 1

set -a
. <(sops decrypt --input-type binary --output-type binary deploy/secrets/prod.env.enc)
set +a

: "${DEPLOY_SSH:?set DEPLOY_SSH}"

if ! command -v uc >/dev/null 2>&1; then
  printf '%s\n' "uc is not installed" >&2
  exit 1
fi

worktree=$(mktemp -d)
trap 'git worktree remove --force "$worktree" >/dev/null 2>&1; rm -rf "$worktree"' EXIT

# Deploy HEAD, never the working tree, so uncommitted work cannot reach production.
git worktree add --detach "$worktree" HEAD >/dev/null

# The host disk is small. Keep the newest 3 denrei images and remove older ones; docker refuses to remove an image a container uses, and a failure must not stop the deploy.
ssh -o BatchMode=yes -o ConnectTimeout=10 "$DEPLOY_SSH" '
  docker images denrei --format "{{.CreatedAt}}|{{.Tag}}" | sort -r | tail -n +4 | cut -d"|" -f2 |
    while read -r tag; do docker image rm "denrei:$tag" >/dev/null 2>&1 || true; done' || true

uc -c "${UC_CONTEXT:-default}" deploy -f "$worktree/deploy/compose.prod.yaml" -y "$@"

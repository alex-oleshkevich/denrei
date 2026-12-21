#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname -- "$0")/.." || exit 1
source scripts/release-worktree.sh

if [[ $(git symbolic-ref --quiet HEAD) != refs/heads/main ]]; then
  printf '%s\n' 'Production releases require the main branch.' >&2
  exit 1
fi

changes=$(git status --porcelain --untracked-files=normal --ignore-submodules=none)
if [[ -n $changes ]]; then
  printf '%s\n' 'Production releases require a clean working tree.' >&2
  exit 1
fi

local_commit=$(git rev-parse --verify HEAD)
release_worktree main
if [[ $(git rev-parse --verify HEAD) != "$local_commit" ]]; then
  printf '%s\n' 'Local main must match origin/main before a production release.' >&2
  exit 1
fi

set -a
. <(sops decrypt --input-type binary --output-type binary deploy/secrets/prod.env.enc)
set +a

: "${DEPLOY_SSH:?set DEPLOY_SSH}"

if ! command -v uc >/dev/null 2>&1; then
  printf '%s\n' "uc is not installed" >&2
  exit 1
fi

# The host disk is small. Keep the newest 3 denrei images and remove older ones; docker refuses to remove an image a container uses, and a failure must not stop the deploy.
ssh -o BatchMode=yes -o ConnectTimeout=10 "$DEPLOY_SSH" '
  docker images denrei --format "{{.CreatedAt}}|{{.Tag}}" | sort -r | tail -n +4 | cut -d"|" -f2 |
    while read -r tag; do docker image rm "denrei:$tag" >/dev/null 2>&1 || true; done' || true

uc -c "${UC_CONTEXT:-default}" deploy -f deploy/compose.prod.yaml -y "$@"

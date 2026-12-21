#!/usr/bin/env bash
set -euo pipefail

source scripts/release-worktree.sh
release_worktree main

publish_image() {
  docker buildx build --push --build-arg ADAPTER_VERSION="$2" \
    --tag "ghcr.io/alex-oleshkevich/denrei-agent-$1:$2" "images/$1"
}

publish_image claude "$1"
publish_image codex "$2"

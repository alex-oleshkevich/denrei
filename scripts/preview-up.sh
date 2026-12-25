#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname -- "$0")/.." || exit 1
source scripts/release-worktree.sh

pull_request="${1:-}"
if [[ ! "$pull_request" =~ ^[0-9]+$ ]]; then
  printf '%s\n' "usage: just preview-up <pull request number>" >&2
  exit 1
fi

read -r state is_fork branch < <(gh pr view "$pull_request" --json state,isCrossRepository,headRefName \
  --jq '"\(.state) \(.isCrossRepository) \(.headRefName)"')
if [[ "$state" != OPEN || "$is_fork" != false ]]; then
  printf '%s\n' "Only an open pull request of this repository gets a preview." >&2
  exit 1
fi

template="$PWD/deploy/compose.preview.yaml"
# uc can build on another host over SSH, which shares the main checkout but no other worktree and no environment.
cd "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")"
release_worktree "$branch"
# The image build ignores .claude, so the key stays out of its layers and a new key does not start a new Rust build.
mkdir -p .claude
sed "s/__PR__/$pull_request/g; s|__APP_KEY__|base64:$(openssl rand -base64 32)|" "$template" > .claude/compose.preview.yaml
uc -c "${PREVIEW_UC_CONTEXT:-xps}" deploy -f .claude/compose.preview.yaml -y --recreate

url="http://denrei-pr-$pull_request.internal:8040"
curl --fail --silent --show-error --output /dev/null --max-time 5 --retry 30 --retry-delay 1 --retry-all-errors "$url/up"
printf '%s\n' "$url runs $(git rev-parse --short HEAD)"

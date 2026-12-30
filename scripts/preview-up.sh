#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname -- "$0")/.." || exit 1
source scripts/release-worktree.sh

pull_request="${1:-}"
if [[ ! "$pull_request" =~ ^[0-9]+$ ]]; then
  printf '%s\n' "usage: just preview-up <pull request number>" >&2
  exit 1
fi

unset UNCLOUD_CONNECT GH_REPO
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
# The build shares its cache with production, so an older Dockerfile could mix up their binaries.
if ! grep -q 'sharing=locked' Dockerfile; then
  printf '%s\n' "Merge main into $branch first: its Dockerfile does not lock the build cache." >&2
  exit 1
fi

# Outside the checkout, where the pull request can neither redirect the file nor copy its secrets into the image.
compose=$(mktemp "$root/.claude/worktrees/preview.XXXXXXXX.yaml")
trap 'rm -f "$compose"; git -C "$root" worktree remove --force "$worktree"' EXIT
sed "s/__PR__/$pull_request/g; s|__CONTEXT__|$worktree|; s|__APP_KEY__|base64:$(openssl rand -base64 32)|; s/__DB_PASSWORD__/$(openssl rand -hex 24)/g" \
  "$template" > "$compose"
uc -c xps deploy -f "$compose" -y --recreate

url="http://denrei-pr-$pull_request.internal:8040"
curl --fail --silent --show-error --output /dev/null --max-time 5 --retry 30 --retry-delay 1 --retry-all-errors "$url/up"
printf '%s\n' "$url runs $(git rev-parse --short HEAD)"

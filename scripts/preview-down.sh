#!/usr/bin/env bash
set -euo pipefail

pull_request="${1:-}"
if [[ ! "$pull_request" =~ ^[0-9]+$ ]]; then
  printf '%s\n' "usage: just preview-down <pull request number>" >&2
  exit 1
fi

context="${PREVIEW_UC_CONTEXT:-xps}"
uc -c "$context" ls | awk -v name="denrei-pr-$pull_request" '$1 ~ "^" name "(-worker|-db)?$" { print $1 }' |
  xargs -r uc -c "$context" rm

# A stopped push leaves a second tag with the address of a temporary registry.
docker images --format '{{.Repository}}:{{.Tag}}' | awk -v tag="denrei-preview:pr-$pull_request" '$0 ~ "(^|/)" tag "$"' |
  xargs -r docker image rm

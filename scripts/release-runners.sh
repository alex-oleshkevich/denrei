#!/usr/bin/env bash
set -euo pipefail

source scripts/release-worktree.sh
release_worktree main
revision=$(git rev-parse HEAD)

target="$(uname -m)-unknown-linux-musl"
version=$(dist plan --output-format=json | jq -er '.releases[] | select(.app_name == "denrei-runner") | .app_version')
tag="denrei-runner-v$version"
existing=$(git ls-remote --tags origin "refs/tags/$tag")
if [[ -n $existing ]]; then
  printf 'Tag %s already exists on origin. Bump the runner version first.\n' "$tag" >&2
  exit 1
fi

TARGET_CC="${TARGET_CC:-cc}" dist build --artifacts=all --tag "$tag" --target "$target"
cd target/distrib
archive="denrei-runner-$target.tar.xz"
sha256sum --check sha256.sum
tar -xJf "$archive" --strip-components=1
./denrei-runner run --help >/dev/null

gh release create "$tag" --target "$revision" --title "denrei-runner $version" --generate-notes \
  "$archive" "$archive.sha256" sha256.sum denrei-runner-installer.sh

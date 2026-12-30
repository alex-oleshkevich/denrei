#!/usr/bin/env bash
set -euo pipefail

SOPS_VERSION=3.13.3
SOPS_SHA256=e5bec3346a873ae91d871550f3e698c1aad962aff462a080e40f25fde17fef6b

bin="$HOME/.local/bin"
mkdir -p "$bin"

curl -fsSLo "$bin/sops" "https://github.com/getsops/sops/releases/download/v$SOPS_VERSION/sops-v$SOPS_VERSION.linux.amd64"
echo "$SOPS_SHA256  $bin/sops" | sha256sum -c -
chmod 755 "$bin/sops"

#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname -- "$0")/.." || exit 1

SOPS_VERSION=3.13.3
SOPS_SHA256=e5bec3346a873ae91d871550f3e698c1aad962aff462a080e40f25fde17fef6b
UC_VERSION=0.20.0
UC_SHA256=cc70dd68d3eb3323736f00266eb5f04b93ee6fdd119732f18492e11ef98530a8

bin="$HOME/.local/bin"
mkdir -p "$bin"

curl -fsSLo "$bin/sops" "https://github.com/getsops/sops/releases/download/v$SOPS_VERSION/sops-v$SOPS_VERSION.linux.amd64"
echo "$SOPS_SHA256  $bin/sops" | sha256sum -c -
chmod 755 "$bin/sops"

curl -fsSLo "$RUNNER_TEMP/uc.tar.gz" "https://github.com/psviderski/uncloud/releases/download/v$UC_VERSION/uc_linux_amd64.tar.gz"
echo "$UC_SHA256  $RUNNER_TEMP/uc.tar.gz" | sha256sum -c -
tar -xzf "$RUNNER_TEMP/uc.tar.gz" -C "$bin" uc
echo "$bin" >> "$GITHUB_PATH"

decrypt() {
  "$bin/sops" decrypt --input-type binary --output-type binary "$1"
}

prod_env=$(decrypt deploy/secrets/prod.env.enc)
set -a
. <(printf '%s\n' "$prod_env")
set +a

# Decrypted values are not GitHub secrets, so mask what bash loaded before any later step can print one.
while IFS='=' read -r name _; do
  [ -n "${!name:-}" ] && echo "::add-mask::${!name}"
done <<< "$prod_env"
unset prod_env

umask 077
mkdir -p "$HOME/.ssh" "$HOME/.config/uncloud"
decrypt deploy/secrets/deploy-key.enc > "$HOME/.ssh/id_ed25519"
cp deploy/known_hosts "$HOME/.ssh/known_hosts"
printf 'current_context: %s\ncontexts:\n  %s:\n    connections:\n      - ssh_cli: %s\n' \
  "$UC_CONTEXT" "$UC_CONTEXT" "$DEPLOY_SSH" > "$HOME/.config/uncloud/config.yaml"

#!/usr/bin/env bash
# Stop gate: format, then clippy must pass; a diff over the cap gets one push-back per turn.
input=$(cat)
cd "${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel)}" || exit 0
# Inert until the scaffold exists: `just fmt lint` needs both the crate and ui/.
[ -f Cargo.toml ] && [ -d ui ] || exit 0
git diff --quiet HEAD -- 2>/dev/null && [ -z "$(git ls-files --others --exclude-standard)" ] && exit 0

if ! out=$(just fmt lint 2>&1); then
  printf 'just fmt lint failed:\n%s\n' "$(tail -n 40 <<<"$out")" >&2
  exit 2
fi

[ "$(jq -r '.stop_hook_active' <<<"$input")" = "true" ] && exit 0
max=${DENREI_MAX_DIFF_LINES:-400}
tracked=$(git diff --numstat HEAD -- . ':!*.lock' ':!*lock.yaml' 2>/dev/null | awk '{n += $1 + $2} END {print n + 0}')
untracked=$(git ls-files -z --others --exclude-standard -- . ':!*.lock' ':!*lock.yaml' | xargs -0 -r cat | wc -l)
if [ $((tracked + untracked)) -gt "$max" ]; then
  echo "The diff is $((tracked + untracked)) lines (cap $max). Drop every line the task did not ask for; if it must stay this big, say why in your final message." >&2
  exit 2
fi

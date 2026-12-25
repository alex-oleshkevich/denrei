#!/usr/bin/env bash
set -euo pipefail

input=$(cat)
command=$(jq -r '.tool_input.command' <<<"$input")
git_call='git( +-[cC] +[^ ]+)* +'

grep -qE "$git_call(commit|push)" <<<"$command" || exit 0

cd "$(jq -r '.cwd' <<<"$input")"
target=$(grep -oE '(\bcd|-C) +[^ ;&|]+' <<<"$command" | head -1 | sed -E 's/^(cd|-C) +//' | tr -d "\"'" || true)
target=${target/#\~/$HOME}
[ -d "$target" ] && cd "$target"

if [ "$(git branch --show-current 2>/dev/null)" = main ] ||
  grep -qE "$git_call(switch|checkout) +main\b" <<<"$command" ||
  grep -qE "${git_call}push[^;&|]*([ :+/\"']main([ ;&|\"']|\$)|--all|--mirror)" <<<"$command"; then
  jq -n '{hookSpecificOutput: {hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: "This commits or pushes to main."}}'
fi

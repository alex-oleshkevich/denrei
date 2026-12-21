#!/usr/bin/env bash

release_worktree() {
  local ref=$1
  if [[ $ref == main ]]; then
    git fetch origin refs/heads/main
    ref=FETCH_HEAD
  fi

  root=$PWD
  mkdir -p .claude/worktrees
  worktree=$(mktemp -d "$root/.claude/worktrees/release.XXXXXXXX")
  git worktree add --detach "$worktree" "$ref" || { rmdir "$worktree"; return 1; }
  trap 'git -C "$root" worktree remove --force "$worktree"' EXIT
  cd "$worktree" || exit 1
}

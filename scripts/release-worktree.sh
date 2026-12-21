#!/usr/bin/env bash

release_worktree() {
  local ref="refs/remotes/origin/$1"
  git fetch --no-write-fetch-head origin "+refs/heads/$1:$ref"

  root=$PWD
  mkdir -p .claude/worktrees
  worktree=$(mktemp -d "$root/.claude/worktrees/release.XXXXXXXX")
  git worktree add --detach "$worktree" "$ref" || { rmdir "$worktree"; return 1; }
  trap 'git -C "$root" worktree remove --force "$worktree"' EXIT
  cd "$worktree" || exit 1
}

#!/usr/bin/env bash

release_worktree() {
  local ref=$1
  if [[ $ref != HEAD ]]; then
    git fetch --no-write-fetch-head origin "+refs/heads/$ref:refs/remotes/origin/$ref"
    ref="refs/remotes/origin/$ref"
  fi

  root=$PWD
  mkdir -p .claude/worktrees
  worktree=$(mktemp -d "$root/.claude/worktrees/release.XXXXXXXX")
  git worktree add --detach "$worktree" "$ref" || { rmdir "$worktree"; return 1; }
  trap 'git -C "$root" worktree remove --force "$worktree"' EXIT
  cd "$worktree" || exit 1
}

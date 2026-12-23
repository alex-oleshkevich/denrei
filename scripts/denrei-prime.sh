#!/usr/bin/env bash
set -euo pipefail

cat <<'EOF'
# Tracking: Denrei prod, project DEN

All work is tracked as Denrei issues and epics in project DEN, through the mcp__denrei__* tools. Beads (bd) is retired: never run bd.

- Start: memory_list {project: "DEN", pinned_only: true} for the standing decisions, then issue_list {project: "DEN", filter: "ready"} or {status: "In Progress"}.
- Read an item: issue_get / epic_get. Plans, specs and the other docs are pages: page_search {home: "DEN"}, then page_get.
- File work: issue_create (type bug or task, epic, parent, labels, priority). Close it: issue_update {status: "Done"} as soon as the work is done.
- Links live in fields, never in the body: blockers via relation_add blocked_by, sub-tasks via parent, grouping via epic, tags via labels, "see also" via related.
- Bodies hold the goal, behavior, done-when checks, code, checks and traps in plain US English. No ids lists, no "Depends on", no checklists of children.
- An epic groups several tasks of one plan. One deliverable that one change ships is an issue, with sub-issues if needed. Give each new epic its own hue.
- Decisions: memory_record {project: "DEN", kind: "decision", text}. Replace an old one with supersedes, never a duplicate.
EOF

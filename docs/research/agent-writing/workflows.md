# Agent work-tracking workflows

Scope: how an agent moves an issue or epic through its life in the tracker, what other tools prescribe, and the state machine Denrei should use. Prose rules for the text itself are in the other files of this folder.

## TL;DR

- Find work with one query: `issue_list {filter: "ready"}`. Take the highest priority item that has no open blockers and no assignee.
- Claim before you touch code: set the assignee to yourself and the status to In Progress in one update, then re-read to confirm you won.
- Post one start comment. Post progress only at milestones, decisions and surprises, never per step.
- A blocker that is an issue becomes a `blocked by` relation. A blocker that is a person, a decision or a secret becomes a comment that names the exact question and the person who can answer it.
- Discovered work becomes a new issue, linked as a sub-issue when it belongs to the same deliverable, as `blocks` when it must land first, and as `related` otherwise. Never widen the current issue.
- Hand off or stop with a comment that says what is done, what is not, where the branch or PR is, and the next step. Then change the assignee. Silent abandonment is the failure users complain about most.
- Move to In Review, not Done, when a human must accept the work. Close only after the acceptance criteria are checked, with a summary that lists verification and follow-up ids.
- Every claim needs a lease. If the agent stops posting, the item becomes stale and a sweep returns it to the ready queue or flags it for a human.
- An epic is planned, then active on its first started issue, then closed when its last child issue is Done. Post a status comment at each milestone and at close.

## Findings

### 1. Lifecycle states that vendors expose

Linear's developer docs define six agent session states: `pending`, `active`, `error`, `awaitingInput`, `complete`, `stale`. Linear tracks them automatically from the last activity the agent emits, and the agent does not set them by hand. A follow-up after the first response can still be sent for 30 minutes before the session is `stale`, and a stale session recovers when the agent sends another activity. [1][2]

Linear's older blog post named only four states (waiting for input, working, completed, errored). The docs are the current source. [3]

Linear's guidance for delegated issues: move the issue to the first `started` status when work begins; if the issue has no delegate and the agent is doing the implementation, set the agent as delegate; if an automation delegated the issue, leave assignment to a human. [2]

GitHub Copilot coding agent: assigning an issue adds an eyes reaction, then a draft PR linked to the issue. The PR timeline logs "Copilot started work", the PR body gets status updates, and a "Copilot finished work" event requests review. The agent cannot mark its PR ready for review, approve it or merge it. Follow-up instructions go in PR comments, because later issue comments are not seen by the agent. [4]

Cursor background agents in Linear: delegate by setting the assignee to Cursor or mentioning it; progress shows in Linear; `@Cursor` in a comment gives follow-up guidance; the issue appears in the My Issues view and the user is notified when the agent needs input or finishes. [5]

Devin in Linear: assignment or a skill label starts a session; progress shows in the agent session; PR URLs attach automatically. Devin does not move Jira cards in the third-party tutorial found, a person does that. [6][7]

### 2. Find work: ready queue

The beads tool defines the cleanest version of the pull model for agents. `bd ready` lists tasks with no open blockers. A dependency keeps the child out of the list until the blocker closes. Claimed, deferred and blocked items are excluded. [8][9]

Beads claim: `bd update <id> --claim` sets the assignee and `in_progress` in one step. The README states it is atomic. A second agent that loses the race gets an "already claimed" answer. [8][9]

Beads hierarchy: IDs nest (`epic`, `epic.1`, `epic.1.1`), and deferring a parent hides its children from `bd ready`. [8]

Kanban pull: work starts only when capacity exists, and a WIP limit makes the constraint visible. Microsoft Learn: the team decides a WIP limit, and a disciplined team does not exceed it. Limits do not apply to the first and last columns. [10][11]

**Opinion:** for agents the WIP limit is one claimed issue per agent at a time. An agent that holds two In Progress issues has broken the limit and should release one before it claims another.

### 3. Claim and race

Beads uses a conditional update: the claim succeeds only if the item is still open and unassigned. [8][9]

Denrei has no documented compare-and-set on `issue_update` in the material read here. Until one is confirmed, the safe pattern is: update, re-read with `issue_get`, check that the assignee is you. If it is not, stop and pick the next ready item. This closes most races, but two writes can still interleave, so the lead should not give two agents the same issue.

**Opinion:** the lead assigns work to named agents. Agents that self-select from the ready queue should only take items with no assignee, and the re-read check is mandatory.

### 4. Blocked: relation or comment

Linear separates the two: `blocked by` is a relation and clears when the blocker is resolved. The relation view then shows the item as unblocked. [12]

Parent and sub-issue is a different mechanism. When all sub-issues are Done, Linear marks the parent Done automatically (since 2024). [13]

Beads and Linear both keep blocked work out of the ready list only when the blocker is a relation, not text. A comment cannot unblock anything. [8][12]

Rule for Denrei: a blocker that is an issue is a relation. A blocker that is a human decision, a credential or an outside party is a comment, because no issue exists to link. The comment names the question and the person who must answer it.

### 5. Discovered work

Linear's relation types are blocking, related and duplicate, and sub-issues are a separate mechanism for breaking a parent into pieces. [12][13] Beads offers hierarchical IDs and dependencies; the README read here does not describe a discovered-from link type. [8]

Shape Up's hill chart and its guidance on unknowns were not found in the research pass, so that part is unverified here.

Rule for Denrei, from the tools above:
- same deliverable, must ship with the parent: sub-issue
- must land before the current issue: `blocks` relation on the current issue
- separate later work: `related` relation
- duplicate of an existing issue: `duplicate` relation, close the new one

The current issue never grows to cover the new work. One line in its comment links the new issue.

### 6. Progress and start notes

GitHub's agent writes its status into the PR body and timeline, not into the issue. [4] Linear's agent emits activities, and "ephemeral" activities are replaced by the next one, which suits temporary states such as "reading the repo". [1]

**Opinion:** Denrei should keep progress in comments on the issue, since the issue is the tracker. Use one start comment, then comments only at milestones: plan agreed, blocker found, scope changed, PR opened, verification done.

### 7. Handoff, review and acceptance

Linear's agent emits a `response` activity when work is complete, and a separate activity type when it needs an action from the user (the type name was cut off in the page read). [1] Cursor notifies the human when the agent needs input or finishes. [5]

GitHub's agent requests review; it does not approve or merge. [4]

Rule for Denrei: an agent never sets Done on work a human must accept. It moves the issue to In Review, names the reviewer, and stops.

### 8. Stale work and abandoned claims

Complaints found in the research pass, all from forum posts and vendor communities and labelled as complaints:

- Atlassian community: after a model switch, Rovo agent runs stayed on "WAITING" under In Progress and never finished. [14]
- A GitHub discussion logs over 100 stuck issues and proposes a stuck-task age threshold as an agent health metric. [15]
- Dash0's support-manager write-up: some tickets sat In Progress after the owner was pulled onto other work. [16]
- Cubeo's troubleshooting guide: a task stuck in progress for too long usually means a silent failure. [17]

Remedies cited in the results: a lease that expires without a heartbeat, after which the next run reclaims the item. This comes from an OpenClaw cron agent's memory note, which marks an item In Progress at start and reclaims it after the lease expires. It is a personal note, not a product, so treat it as a pattern and not as proof. [18]

Vendor "stale ticket" agents (ClickUp, Taskade) detect tickets that went quiet; they do not fix the claim. [19][20]

### 9. Epics

Linear's parent and sub-issue model closes the parent when children are done. [13] Denrei has epics, not Linear's parent-child automation, so the agent or the lead closes the epic by hand.

Denrei rule: an epic has four states in practice: planned (plan page linked, no child started), active (first child In Progress), closing (all children Done, final status comment written), closed. A plan page is not closed when its epic closes; it becomes history and stays linked.

### 10. Cannot finish

No vendor in the research gives a complete rule. The consistent pattern across Linear's `error` state, Copilot's need for a human review, and the stale-claim complaints is:

- stop, do not guess
- comment with what was tried, what failed, the exact next step
- file any blocker as a relation or a question comment
- return the item to the ready queue (status To Do, no assignee) or hand it to a named person
- never leave the item In Progress with no owner

## Recommended state machine for Denrei

Status names below are the target set. Check the names in project DEN before use; if a name is missing, use the closest existing status and say so in the lead's status table.

| From | Action | Tool call | Minimal comment |
| --- | --- | --- | --- |
| To Do (ready) | Find | `issue_list {filter: "ready"}` | none |
| To Do | Claim | `issue_update` assignee = self, status = In Progress; then `issue_get` to confirm assignee | none (the start comment carries it) |
| In Progress | Start | `comment_create` | "Started. Plan: <one line>." |
| In Progress | Milestone | `comment_create` | "<Milestone>: <fact>. Next: <step>." |
| In Progress | Blocked by issue | `relation_add` type blocked by; status stays In Progress | "Blocked by DEN-n." |
| In Progress | Blocked by person or decision | `comment_create` mention the person; status stays In Progress | "Need <decision> from <person> to continue: <exact question>." |
| In Progress | Discovered work | `issue_create`, then `relation_add` (sub-issue, blocks or related) | "Found <issue ref>: <one line>. Not in this scope." |
| In Progress | Hand off | `comment_create`, then `issue_update` assignee = new owner | "Handing off. Done: <x>. Not done: <y>. Branch/PR: <link>. Next: <step>." |
| In Progress | Ready for acceptance | `issue_update` status = In Review | "Ready for review: <PR link>. Check: <what>." |
| In Review | Accepted | `issue_update` status = Done (by the reviewer) | none; the reviewer's comment is the record |
| In Review | Changes requested | `issue_update` status = In Progress; comment | "Changes: <list>. Reopened." |
| In Progress or In Review | Cannot finish | `comment_create`, `issue_update` assignee = none, status = To Do | "Stopped. Tried: <x>. Failed: <y>. Next step for whoever picks up: <z>." |
| In Progress | Verified, no review needed | `comment_create`, `issue_update` status = Done | "Done. Changed: <files>. Verified: <checks>. Follow-ups: <ids or none>." |
| Done | Regression reported | `comment_create`, `issue_update` status = In Progress, assignee = self if claiming | "Regression: <symptom>. Reopened." |
| Any | Lease expired (stale) | sweep sets status To Do, assignee = none | "Released: no update for <N> hours. Last state: <last comment>." |

Notes on the table:
- The Claim row is the only write that needs the re-read. Every other transition is a single write.
- A comment is the only place the reason lives; the status alone never explains a move.
- The Done row for agents is only for work that needs no acceptance. Otherwise use In Review.

## Stale and lease rules

- Each In Progress item has an owner and a last-update time. The last update is the newest comment or status change.
- An agent that works on an item posts at least one comment every time it spends about 30 minutes on it. Linear's 30-minute stale window for agent sessions is the reference point. [1]
- A sweep, run by the lead or a scheduled job, lists In Progress items with no update for the agreed window. Start with 4 hours for active agent work and 24 hours for items with a human owner. These numbers are **Opinion** and should be tuned after a week.
- A stale item is released, not closed: status To Do, no assignee, one comment that says why. The lead decides whether to reassign.
- A released item keeps its relations. Do not delete work history.

## Epic lifecycle and slicing

Plan page → epic → issues:
- The plan page holds the why, the constraints and the slices. It follows the plan-precision and human-plan-page rules, not this file.
- The epic groups the issues of one plan. It has no work of its own.
- Each issue is one deliverable one change ships. An issue needs sub-issues only when it has steps that need separate review.

Epic status path: planned → active → closing → closed.
- planned: plan page linked, no child started.
- active: first child In Progress. Post an epic comment "Active: <n> of <m> issues done."
- closing: all children Done or cancelled. Post the final status comment with the outcome and the links.
- closed: set the epic status Done; the plan page stays linked.

Status comments on an epic: one at activation, one per week while active, one at close. Keep each to three lines: what is done, what is next, what is at risk.

## Anti-patterns and complaints

- Stale In Progress: the issue says work is happening, nothing has happened for days. [14][15][16]
- Silent abandonment: an agent stops and leaves no comment, so the next person must read the diff to learn what happened. [17]
- Status as the only record: a move to Done with no summary. The reader cannot tell what was verified. [4]
- Blocker as text: "blocked by DEN-12" written in the body, not as a relation, so the ready queue still offers the item. [8][12]
- Scope creep through discovered work: the current issue absorbs the new work and grows. Linked issues keep the scope honest.
- Progress per keystroke: a comment for each step buries the signal. One milestone comment is enough.
- Agents approving their own work: an agent that sets Done on its own review. GitHub's agent is barred from approving its PR, and that bar is a good default. [4]

## How other tools do it

| Tool | What it ships for work tracking | Gap |
| --- | --- | --- |
| Linear | Agent session states, delegation, relations (blocking, related, duplicate), sub-issues that auto-close the parent, My Issues view for delegated work. [1][2][12][13] | Session states are visible to users but not a human-readable status history. |
| GitHub Copilot coding agent | Assign an issue, draft PR, status in PR timeline, review request, no self-merge. [4] | Work status lives in the PR, not the issue. |
| Cursor in Linear | Delegate by assignee or mention, real-time status, follow-up by comment. [5] | Depends on Linear's session model. |
| Devin in Linear | Assign or label to start, PR link attached to the session. [6] | Devin does not move Jira cards in the tutorial found. [7] |
| Beads | Ready queue, atomic claim, dependency-based blocking, close with reason. [8][9] | Local-first Dolt store; the claim is atomic only on some backends. |
| Kanban (Anderson, Microsoft Learn) | WIP limits, pull, visible policies. [10][11] | Not an agent tool; the principle applies. |
| Jira / Rovo | Not verified in the research pass. | Search returned nothing usable. |
| Shape Up | Not verified in the research pass. | Search returned nothing usable. |
| Factory | Vendor page: triggers from assignment or @mention, diffs and PR from Linear. [21] | Marketing claims, unverified. |

## Open questions

- Denrei's exact status names and whether `issue_update` offers a compare-and-set. Both must be read from the live API before the claim rule is final.
- Whether Denrei will run a scheduled stale sweep, or the lead runs it by hand.
- Whether a Denrei agent session model (like Linear's) is planned; without it, the comment is the only progress record.

## Sources

1. Linear, Agent Interaction (developer docs): https://linear.app/developers/agent-interaction
2. Linear, Agent best practices (developer docs): https://linear.app/developers/agent-best-practices
3. Linear, "Our approach to building the agent interaction SDK": https://linear.app/blog/our-approach-to-building-the-agent-interaction-sdk
4. GitHub Docs, Using Copilot to work on an issue: https://docs.github.com/en/copilot/using-github-copilot/coding-agent/using-copilot-to-work-on-an-issue
5. Linear changelog, Cursor agent (2025-08-21): https://linear.app/changelog/2025-08-21-cursor-agent and Cursor docs, Linear integration: https://docs.cursor.com/en/integrations/linear
6. Devin docs, Linear integration: https://docs.devin.ai/integrations/linear
7. Fast.io, Devin and Linear guide (third-party): https://fast.io/resources/devin-ai-linear.md
8. Beads README (steveyegge/beads, gastownhall fork as fetched): https://raw.githubusercontent.com/steveyegge/beads/main/README.md
9. Beads, dependencies and ready work (Mintlify mirror): https://www.mintlify.com/steveyegge/beads/concepts/dependencies
10. Microsoft Learn, What is Kanban: https://learn.microsoft.com/en-in/devops/plan/what-is-kanban
11. Kanban guide (Nulab): https://nulab.com/learn/project-management/kanban-guide/
12. Linear docs, Issue relations: https://linear.app/docs/issue-relations
13. Linear docs, Parent and sub-issues: https://linear.app/docs/parent-and-sub-issues and changelog 2024-09-06: https://linear.app/changelog/2024-09-06-auto-close-parent-and-sub-issues
14. Atlassian community, Rovo automation after model change (complaint): https://community.atlassian.com/forums/Rovo-questions/Anyone-Else-s-Automation-Break-Since-the-New-Rovo-Model/qaa-p/3218623
15. GitHub discussion, petry-projects (complaint, stuck-issue count): https://github.com/petry-projects/.github/discussions/763
16. Dash0, ticket SLA watchdog write-up (support manager account): https://dash0.com/blog/ticket-sla-watchdog
17. Cubeo docs, troubleshoot stuck tasks: https://docs.cubeo.ai/documentation/docs/human-in-the-loop/troubleshoot-stuck-tasks
18. OpenClaw memory note on claim and lease (personal log, used only as a pattern): https://openclaw.tail18850e.ts.net/memory/2026-02-06-1536.md
19. ClickUp, Stale IT Ticket Detector agent template: https://clickup.com/brain/agents/templates/listings/stale-it-ticket-detector
20. Taskade, Ticket Aging Agent: https://www.taskade.com/agents/workflow/ticket-aging-agent
21. Factory, Project Manager: Assign tickets to AI (vendor page): https://factory.ai/product/ai-project-manager
22. Cursor forum, cloud agent UI keeps showing "running" after finish (complaint): https://forum.cursor.com/t/cloud-agent-ui-keeps-showing-running-after-the-agent-has-finished/175458

# Workflows

Original spec sections: §4.22 (new; §4.19 is AI providers, §4.20 design, §4.21 Roadmap). Section numbers (§) in this file keep the original spec numbering; see the map in `README.md`.

### 4.22 Workflow builder — P1

A **workflow** is one trigger followed by steps with branches: "when this happens, do that". Built in `ui/src/features/workflows`, mock engine in `ui/src/mock/workflow-*.ts` and `workflows.ts`.

#### Product shape
- **Scope: project** (D4). A workflow belongs to one project and sees only its events. Loops tagged with workspace scope also see every project's events; general workspace scope is W4.
- Fields: name, `enabled`, `status` (`draft | published`), `version` (0 until first published), draft graph, last published snapshot, owner. **New workflows start disabled.** Runs use the published snapshot; editing the draft changes nothing until Publish.
- Project feature **Workflows** (`project.features.workflows`, on by default). Off hides the sidebar item, routes and ⌘K commands, and `fireWorkflows` does nothing; data is kept (domain-model.md, Project features).
- Triage rules, the Done-gate "mark Done on Production" switch and the release "Also runs" setting stay simple settings; workflows do not replace them yet.
- **Loops are workflows** (D1, `loops.md`): a loop is a workflow tagged as one (`loop` settings: slug, description, icon, scope, connectors, access, filter text) with a Schedule or Issue trigger and one Run agent step. Loop runs are workflow runs that also carry the agent's output and the person's feedback. The Loops page is a filtered view over these workflows; they also appear in the Workflows list, marked "Loop".

#### Editor
- **Auto layout only** (D2): nodes flow top to bottom; the user edits structure, never geometry. No dragging.
- Insert with **+** on any edge or branch end, opening a searchable, keyboard-first node picker. Deleting a node closes the gap.
- A **docked inspector** edits the selected node with the app's usual pickers; under 900 px it is a full-page step editor.
- Keyboard: arrows move between nodes, Enter opens the inspector, `/` or `A` the picker, ⌘Z / ⇧⌘Z undo and redo, Delete removes. Every node has an accessible name ("Step 2: If issue priority is Urgent").
- Library `@xyflow/react` (MIT) with `@dagrejs/dagre` layout, both lazy-loaded with the editor chunk; the entry chunk stays within its budget.
- **Describe your workflow**: the New workflow dialog takes a plain-language description; "Draft workflow" has the assistant (`mock/workflow-assistant.ts`, keyword heuristics over the node catalog, no real model) pick a trigger and steps. The draft opens in the editor like any other draft: off, unpublished, no version saved, fully editable.
- **Versions** (⋯ › Versions): every Publish (summary "Published"), every "Save current draft as a version" and every Restore saves a version (number, author, time, change summary, and the name, trigger and graph). The dialog lists them newest first, marks the newest version equal to what runs now with a **Published** badge, and previews one read-only (trigger and steps). **Restore** first saves the current draft as a version (unless it equals the newest one), then copies the chosen version into the draft (undoable) and saves that as a new version. Nothing is published by a restore. Versions persist with the workflow.
- **On error** per action step (inspector; flow, Classify and approval steps don't offer it): *Stop the run* (default), *Continue to the next step* (the step is logged `failed`, the run goes on), or *Follow the On error branch*, which adds an `error` output (the main output reads "Success"). A failed step then runs only the error branch; a successful one skips it ("No error: the step succeeded"). Switching away from the branch removes its steps. Validation accepts the extra output; an empty error branch is a warning.

#### Node catalog (29 as built)
Exactly one trigger, always the first node.

| Group | Node | Does | Branches |
|---|---|---|---|
| Trigger | Issue status changed | issue moves to a status or category; filters: to, to category, from, labels, assignee | one |
| Trigger | Issue created or updated | created, assigned, label added, comment added, or any change; label filter | one |
| Trigger | Pull request event | opened, approved, changes requested, checks passed, merged, closed; repo and branch filters; outputs PR and the linked issue | one |
| Trigger | Release stage advanced | a release enters a stage; from-stage and release filters | one |
| Trigger | Manual | button on an issue or a release | one |
| Trigger | Schedule | every N hours, days or weeks at a time of day (used by Loops; the demo has no scheduler, Loops' Run now starts it by hand) | one |
| Trigger | Webhook | POST to `/webhooks/<path>`; the JSON body is the payload | one |
| Trigger | Deployment | a deployment finishes in an environment (status filter) | one |
| Trigger | Sentry issue | a Sentry issue is created or regresses; project filter and a minimum level (warning < error < fatal); payload mocked in the demo | one |
| Flow | If / else | conditions (all / any rules) on data | `yes`, `no` |
| Flow | Switch | first matching case, up to 8, plus otherwise | one per case, `otherwise` |
| Flow | Delay | wait minutes, hours or days; the run pauses and resumes on its own | one |
| Flow | Wait for event | pauses until a matching event about the same issue or release the run started on (any project event when it has neither), or the timeout | one, `timeout` |
| Flow | For each | runs the `body` steps once per item of a list (at most 50 per run), then continues; the step log shows the body's last item and how many items ran | `body`, `done` |
| Flow | Parallel | runs both branches; a failure or Stop ends only its own branch | `branch1`, `branch2` |
| Flow | Stop | end the run, optionally marked failed with a message | none |
| Action | Set status | move the issue | one |
| Action | Set field | priority, assignee, add labels, release | one |
| Action | Comment | comment on the issue | one |
| Action | Notify | in-app inbox notification to a person | one |
| Action | Advance release | move a release to a chosen stage | one |
| Action | Create issue | title, description, status, priority, assignee | one |
| Action | Run workflow | start another workflow with a Manual trigger (depth-limited) | one |
| Action | HTTP request | method + URL; mocked response (status, body) in the demo, never fetched | one |
| Action | Create/update page | creates a project page, or updates the page with the same title | one |
| Agent | Run agent | start a session with instructions; output the session id | one |
| Agent | Classify | the mock model in `mock/ai.ts` picks one of N labels | one per label |
| Agent | Ask for approval | creates an inbox approval and pauses until answered (Workflows list) | `approved`, `rejected`, `timeout` |
| Data | Set variable | name a value for later steps | one |

Left out: code nodes, per-app connectors, rollback, unlimited loops.

**In the mock:** Delay and Wait for event pause the run (`waiting`) and resume from the persisted pending state; a pause whose time already passed (after a reload) resumes right away, and the store loads at app start when pauses were saved. A resumed run keeps its original "Matched" trigger step and takes its status from all its steps. The Workflows list shows waiting runs with when they continue or time out, Approve / Reject for approvals, and **Cancel run** (the run is recorded `skipped`). Ask for approval creates an inbox item and pauses until answered in the Workflows list; Classify runs the keyword heuristic in `mock/ai.ts`; HTTP responses and the Sentry payload are mocked, never fetched. Real durable waits and approvals are backend work. The workflow store persists to `localStorage` under a key that carries the schema version (`denrei.workflows.v3`); a stored workflow whose trigger or graph has the wrong shape, or a pause that can't be resumed, is dropped on load, and a loop's Run now interrupted by a reload is finished.

#### Data and "Use data"
- Every field marked as taking data has a **Use data** picker listing upstream outputs (`Trigger › Issue › Title`, `Set variable › ticket_title`) and inserts a chip; only outputs of nodes before it in the graph are offered (D3).
- A small **expression box** is the escape hatch (`trigger.issue.assignee`), checked by a validator; unknown references are errors. No code node.
- Outputs are typed (text, number, status, priority, person, labels, release, stage, boolean); conditions offer operators fitting the type.

#### Validation
Always visible panel. Errors block Publish; warnings do not. Checked: required fields missing, unknown data references, steps unreachable from the trigger, an agent that no longer exists (error) or is paused (warning), Run workflow pointing at a missing workflow, itself, or one without a Manual trigger (errors) or an unpublished one (warning), Delay, Ask for approval or Wait for event inside For each or Parallel (error: a paused run resumes one step, not one item or one branch), empty branches (warning), a workflow with only a trigger (warning).

#### Test and runs
- **Test** runs the draft in **dry-run** on a real recent event chosen from a list ("MOB-142 moved to Done · 2h ago"). Actions report what they *would* do (`would-do`) and nothing changes.
- **Run for real once** runs the draft on the chosen event for real, after a confirm, and records a run.
- A **run** records workflow, version, start, duration, status (`ok | failed | skipped | waiting`), the event summary, optional parent run, and a **step log**. Each step has a status (`ok | skipped | would-do | failed | waiting`), a message (the reason for a skip or the error), input, output, timing and the branch taken. Every node reports a result, including "skipped: condition false"; there are no silent skips.
- Opening a run shows the editor canvas read-only with ✓ / ✗ / skipped on the nodes and input / output in the inspector.

#### Triggering and `fireWorkflows`
Mock actions call `fireWorkflows(event)`: issue status changes (`setIssueStatus`), the Done gate override (`overrideDone`), release stage changes (`changeReleaseStage`), the ship dialog, new issues (`createIssue`, change `created`), comments (`addComment`, change `commented`; comments a workflow posts don't fire, since they carry no cascade chain), finished deployments (`recordDeployment` with status ok or failed, kind `deployment`, with the app and every shipped issue; a running deployment doesn't fire; the trigger's environment matches any capitalisation) and Sentry issues (`fireWorkflows(sentryEvent(...))` from `mock/workflow-fire.ts`, the regression after the linked issue reopens). The demo has no pull request source, so Pull request triggers only run from Test and Run for real. A workflow with a Webhook trigger has **⋯ › Send test webhook**, which posts a test payload to its path and says whether a run started. `fireWorkflows` is a no-op when the event's project has Workflows off; otherwise the engine starts every **enabled, published** workflow of that project whose trigger matches, plus workspace-scoped Loops. One event starts one run per workflow (dedupe key `eventId:workflowId`). In the backend, events come from the event log (live-sync.md §4.14).

#### Guards
- **Cascade depth 5**: an action that triggers another workflow (status change, stage advance, Run workflow) carries the chain; at depth 5 the next run is recorded as `skipped` with the reason.
- **No self re-trigger**: a workflow already in the chain never runs again in it (skipped run, with the reason).
- **Rate limit** per workflow (20 runs/minute default, `rateLimitPerMinute`) and a daily action budget (200 actions/day default, `dailyActionBudget`): past either, the run is recorded `skipped` (rate/budget) or fails at the step that would exceed the budget. Only runs that started count toward the rate limit; runs skipped by a guard do not. Both are enforced in the mock.
- **Auto-disable** after 5 consecutive failed runs, shown on the workflow row with the reason and an inbox notification to the owner; turning it back on clears the streak. Enforced in the mock.
- Run agent obeys the agent's permission level; with *suggest* the run pauses at an inbox approval.

#### Identity
Runs act as the workflow owner. Changes made by a workflow appear in issue activity as "Moved to In Review by workflow *Review → In Review*" and "Set priority Urgent by workflow *X*"; created issues say "Created by workflow *X*". Comments and notifications are authored by the workflow on the owner's behalf.

#### Permissions
Project members create and edit workflows; the owner and project admins publish, enable, disable and delete. Run for real needs the right to make the changes the workflow makes. Viewers see workflows and runs read-only.

#### UI map
- **Workflows** sidebar item: list (name, Loop marker, trigger summary, last run status, enabled toggle), templates, **New workflow** (describe it, or start blank or from a template).
- **Editor**: top bar (name, Draft / Published, Test, Publish, ⋯ with duplicate, run history, versions, send test webhook for Webhook triggers, delete), canvas, docked inspector (with On error), validation panel, runs tab.
- **Publish** shows what triggers it and the last 5 events it would have matched.
- **Templates** (day one): PR approved → move and start the reviewer agent; moved to Done → notify the reporter; release enters a stage → comment on open issues; and the others in the product plan.

#### Phases
- **W1**: model and store, list, editor with auto layout, inspector, validation, dry-run test, run history; nodes Issue status changed, Issue created or updated, Set status, Comment, If / else, Delay, Notify, Run agent, Ask for approval. (The mock ships all 20 nodes above.)
- **W2**: Parallel, For each, Deployment trigger, HTTP request, more templates.
- **W3** (built in the mock): Wait for event, Webhook trigger, page actions, "Describe your workflow" assistant draft, versions list, per-node On error branch.
- **W4**: Sentry trigger and **Loops migrated into workflows** (D1) are built in the mock; general workspace scope is still open.

#### Decisions taken
- **D1** Loops are workflows with a Schedule or Issue trigger and one Run agent step; the Loops page is a filtered view (done in W4).
- **D2** Auto layout only.
- **D3** Data picker plus an expression box.
- **D4** Project scope for v1.

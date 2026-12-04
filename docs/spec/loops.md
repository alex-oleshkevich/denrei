# Loops

Original spec sections: §4.18 (new). Section numbers (§) in this file keep the original spec numbering; see the map in `README.md`.

### 4.18 Loops — P1
Agent automations, modelled on Linear Loops: an installed agent runs written instructions on a schedule or when an issue event matches.
> **Loops are workflows (D1, done in workflows phase W4):** a loop is a workflow (`workflows.md`, §4.22) tagged as a loop, with a Schedule or Issue trigger and one *Run agent* step. The loop's trigger becomes the workflow trigger (schedule → Schedule; triage → Issue status changed to a triage status; issue created / updated / comment → Issue created or updated), its runs-as agent and instructions become the Run agent step, and the rest (description, icon, scope, connectors, access, filter text) is kept on the workflow's `loop` settings. The Loops page shows the published workflow; a loop edit goes live at once without a new version (applied to the published snapshot and to the draft, so unpublished changes made in the workflow editor stay a draft). **The filter text is not applied in the demo**: it is shown on the loop, and every issue event of the trigger's kind starts the loop. Loop runs are workflow runs carrying the agent output, feedback and follow-up questions; a Run now interrupted by a reload is finished on load. The Loops page (`/loops`, unchanged URL) is a filtered view over these workflows; a loop's ⋯ menu has **Open as workflow**, and the Workflows list marks them "Loop". There is no separate loops store. Workspace-scoped loops start on events from every project.

**Fields** (`loops`)
- `title`, `description`, `enabled`, `owner` (user), **runs-as agent** (an installed agent, §4.9), **scope** (`workspace` | `project`).
- **Trigger**: one of
  - `schedule {start, every, unit: minute|hour|day|week|month, at?}`
  - `issue_created | issue_updated | triage | comment` with a **filter** (same filter model as views).
- `instructions` (markdown; sent to the agent).
- `connectors`: external tools/MCP servers the run may use.
- **Access**: projects (within scope), reasoning level, web access, code access `off | read | write`, allow externally-synced changes, workspace-admin capability.

**Runs** (`loop_runs`)
- Started by the schedule, **manually** ("Run now"), or by a matching issue event (the run references that issue).
- Status `running | ok | failed`; records started/finished, duration, **output** (markdown) or **error**.
- Feedback 👍/👎 per run, and **Ask about this run** (opens the Assistant with the run as a context chip).
- Run history per loop; runs are retained like activities.

**Templates**: a gallery of ready loops (e.g. weekly triage digest, stale-issue sweeper, release readiness report, daily standup summary); "Use template" prefills the fields, saved disabled.

**Delivery**: a loop run is an **agent session** with trigger `loop` (anchored on the loop run, or on the issue for issue triggers). It reuses session delivery (webhook / mcp / channel / runner, `agents-and-delegation.md` §4.9), the session state machine, Stop, and external URLs. `promptContext` gains a `<loop>` block with the instructions, trigger, access and (for issue triggers) the matched issue.

**Permissions**: the loop owner and workspace admins edit, enable/disable and delete. The **workspace-admin** capability restricts editing to the owner and admins. Runs act with the runs-as agent's allowed projects and the loop's access; the agent's `on_behalf_of` is the loop owner.

**Scheduler**: the Laravel scheduler evaluates schedules; issue triggers are consumed from the event log (§4.14) with a per-loop dedupe so one event starts one run; loops that fail repeatedly are auto-disabled with a notification to the owner.


**Internal runner**
- **Runs as** lists internal agents with the Loops skill.
- A run records the agent, the effective model and tokens, and shows them on the run row.
- "Run now" starts an internal-agent session (`kind: loop`). When AI is off or the background budget is reached, Run now and scheduling are disabled and the reason is shown.
**UI**: Loops page (list: title, trigger, agent, scope, last run status, enabled toggle), loop detail (fields, instructions editor, runs table, ⋯ › Open as workflow), "New loop" from scratch, template, or Assistant loop draft card.

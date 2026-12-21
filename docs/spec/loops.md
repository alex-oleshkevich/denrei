# Loops

Original spec sections: §4.18 (new). Section numbers (§) in this file keep the original spec numbering; see the map in `README.md`.

### 4.18 Loops — P1
A **loop** is written instructions that a workspace agent runs on a schedule. Each due time opens a new agent session for that agent, with the instructions as its first prompt. A loop's run history is its list of sessions. Loops are a workspace page, not a project page, and a loop can point at any project.

**Fields** (`loops`)
- `title` (1–256 characters), `description` (optional, up to 2,000), `instructions` (markdown, up to 100,000 characters).
- `agent`: an active agent of the workspace (§4.9). Empty while the loop is a draft. The agent needs a connected runner only when a run starts.
- `owner`: a human member. Every run starts as the owner.
- `project`: optional. A loop without a project runs without one.
- `recurrence`: the schedule, see Schedule. `starts_on`: the first day a run may fall on.
- `enabled`: on or off.

**Schedule**
- The schedule is an RRULE (RFC 5545) without a start time. The server adds the start from `starts_on` and the workspace timezone. The rule is at most 500 characters.
- Only the subset the Repeat picker writes is accepted:
  - `FREQ` is `HOURLY`, `DAILY`, `WEEKLY` or `MONTHLY`. `INTERVAL` is 1–99.
  - `BYHOUR` is one hour from 0 to 23 (not with `HOURLY`). `BYMINUTE` is one minute from 0 to 59.
  - `BYDAY` lists one or more weekdays with `WEEKLY`. With `MONTHLY`, it is one weekday with `BYSETPOS` 1, 2, 3, 4 or -1.
  - `BYMONTHDAY` is one day from 1 to 31, with `MONTHLY` and without `BYDAY`.
  - `COUNT` (1–999) or `UNTIL` (a date), not both. `UNTIL` ends on that day in the workspace timezone. An end date before the start date previews no runs.
- Any other part, a repeated part or a `DTSTART` is rejected with "Use a schedule the Repeat picker can show." The smallest gap between runs is one hour.
- **Timezone:** each workspace has one timezone, `UTC` by default. Every run time and every "Times in …" label uses it. The timezone must be an IANA name; otherwise the server answers "Choose a timezone from the list." A workspace owner or admin changes it. The change recomputes the next run of every enabled loop in the workspace at once.
- `starts_on` must be within one year before and two years after today. Otherwise the server answers "Choose a start date within the last year or the next two years."
- **Next run:** the first occurrence after now. Missed occurrences (a stopped scheduler, a loop that was off) are skipped, never replayed. A rule with no later occurrence turns the loop off.
- **Daylight saving time:** a skipped local time moves forward by the size of the gap. If clocks jump from 02:00 to 03:00, a 02:30 run starts at 03:30. A repeated local time runs once, at its first occurrence. Hourly schedules step in absolute time from the first scheduled time on `starts_on`.
- The editor shows the next three run times. The server computes them from the rule before save.

**On and off**
- A loop turns on only with an agent, non-blank instructions and a next run. Otherwise the server answers 422 on the field: "Choose the agent that runs this loop.", "Write the instructions." or "This schedule has no upcoming run."
- Turning on computes the next run. Turning off clears it.
- A change to an enabled loop is checked as a whole. A change that breaks these rules is rejected, and the loop stays as it was.
- A due loop whose agent or owner has left the workspace turns off and does not run.

**Who may do what**
- Any active human member lists and reads loops, and creates them. "New loop" opens a create dialog (title, description, Runs as, project, owner, Repeat, instructions). Fields left empty take the draft defaults: titled "Untitled loop", off, daily at 09:00, starting today, owned by the member. Titles are trimmed. A blank title takes the default on create and returns 422 on edit. An empty description clears it. A rejected field saves nothing. After it saves, the dialog closes, the user stays where they were, and a toast offers Open.
- Only a workspace owner or admin gives a loop to another owner; anyone else gets "Only a workspace owner or admin can give a loop to someone else."
- The owner, and the workspace owners and admins, edit a loop, turn it on or off, run it now, duplicate it and delete it. Other members see the loop page read-only.
- Agent tokens receive 403 on all loop routes.
- A loop id from another workspace returns 404.

**A run**
- A run is an agent session. It has the loop's agent, the owner as the person who started it, the loop's project, the instructions as the first prompt, and the loop's title as its title. The session records the loop it came from, so the loop's history is its sessions.
- A run follows the rules of any session: the agent's runner, its default model and effort, its Stop, and the idle close. The agent's MCP access applies as in any session.
- A scheduled run and "Run now" both open a run. The runner gets the prompt as soon as the run opens, even when the scheduler runs in another process. A tick with a disconnected or missing runner opens no session, advances the schedule, and logs why it was skipped. Run now returns 409 with “<agent> is offline.” or “<agent> has no runner.”
- "Run now" works on a turned-off loop and leaves the next scheduled run as it is. It is rejected with 422 on a draft, or a loop with no agent or blank instructions. It is rejected with 409 "This loop is still running." while the loop is in flight.
- **In flight:** a loop is in flight while one of its open sessions is running or waiting for an approval, or holds a prompt the runner has not received. A closed session never counts. A scheduled time that comes while the loop is in flight is skipped, and the next run still advances.
- A run that cannot start (for example, the agent has no connected runner) fails and is logged as a warning. The next run still advances.
- Deleting a loop keeps its sessions. They stay in the workspace without a loop.

**Duplicate and delete**
- Duplicate copies the title as "<title> (copy)" (cut to 256 characters), the description, instructions, project, agent and schedule. The copy is off and owned by the member who duplicates it.
- Delete removes the loop at once. Its sessions remain.
- A workspace holds at most 200 loops. Duplicating at the limit is rejected with the same message as creating one.

**Lists and pages**
- **Loops page** (`/<workspace>/loops`, a sidebar item after Sessions): tabs "Mine" and "All", a Status filter (All, On, Off) and search by title. Rows are grouped under "Workspace" and then by project. Each row shows the last run's status, the title, the schedule in words (for example "Every weekday at 9:00") with "Next in 3h", the agent, the owner, the last run and the on or off switch. Empty states: "No loops yet", "You own no loops" and "No loops match".
- **Loop page** (`/<workspace>/loops/<loop_id>`): the breadcrumb Loops › title, a "Run now" button, and a "···" menu with Run now, Duplicate, Turn on or Turn off, and Delete loop. A row's right-click menu has the same items in the same order.
  - **Overview:** inline title and description and the Instructions (markdown) in the main column; the on switch, Runs as, Project, Owned by and Repeat (with the next run times) in the Properties aside. A failed last run shows a "Last run failed" banner that opens that run.
  - **Run history:** the loop's sessions, every status including closed, newest first. It shows "No runs yet" with a "Run now" button when empty. A row opens its session.
- Lists and pages update live when a loop changes, when a run starts or ends, and when a project is deleted.

**Commands** (`ui/src/commands/registry.ts`)
- Global: New loop (`C` on the Loops page). Loop scope: Run now, Duplicate, Turn on, Turn off, Delete loop, Copy loop link, and Change agent, project, owner or repeat on the Overview. Loops list: Open loop, next and previous loop (`J`, `K`), turn on or off (`Space`), run now (`R`). Navigation: Go to Loops.
- The ⌘K palette, the "···" menu and the `?` sheet offer the same commands, with hotkeys from the registry only.

**Not built yet**
- Triggers on issue events (created, updated, triage, comment), with filters.
- Templates, and auto-disable after repeated failures with an owner notification.
- Loop connectors, access settings and the workspace-admin capability.
- Per-loop model and effort. Runs use the agent's defaults.
- A read-only MCP servers section on the loop page.
- Loop MCP tools, run feedback (👍/👎) and "Ask about this run".

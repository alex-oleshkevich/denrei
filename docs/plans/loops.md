# Loops

The backend PR ships the data model, scheduler, and API. The UI PR ships the Repeat picker, screens, commands, and feature status.

## Acceptance criteria

| # | Given / when | Then |
|---|---|---|
| 1 | a member, `POST /workspaces/{slug}/loops {}` | 201; `title: "Untitled loop"`, `enabled: false`, `next_run_at: null`, `recurrence: "FREQ=DAILY;BYHOUR=9;BYMINUTE=0"`, `starts_on` today in the workspace timezone, `owner` the caller |
| 2 | a workspace with 200 loops, `POST …/loops` | 422 on `title`: "A workspace has at most 200 loops." |
| 3 | a non-member, any loop route | 404 |
| 4 | a member who is not the owner nor an admin, `PATCH`, `DELETE`, `POST …/runs`, `POST …/duplicate` | 403 |
| 5 | `PATCH {enabled: true}` on a loop with no agent or empty instructions | 422 on `agent_id` "Choose the agent that runs this loop." or on `instructions` "Write the instructions." |
| 6 | `PATCH {enabled: true}` on a complete loop, workspace `Europe/Warsaw`, recurrence daily 09:00, now 2027-01-04 10:00 UTC | `next_run_at` 2027-01-05T08:00:00Z |
| 7 | the same rule, now 2027-03-28 05:00 UTC (the day clocks go forward) | `next_run_at` 2027-03-28T07:00:00Z |
| 8 | `PATCH {recurrence: "FREQ=MINUTELY"}`, `"FREQ=DAILY;BYSECOND=5"`, a `DTSTART`, or 501 chars | 422 on `recurrence`: "Use a schedule the Repeat picker can show." (over 500: the length message) |
| 9 | `PATCH {project_id}` or `{agent_id}` from another workspace, or `{owner_id}` of an agent | 422 on that field |
| 10 | `PATCH {enabled: false}` | `next_run_at: null` |
| 11 | `POST …/loops/preview {recurrence: "FREQ=WEEKLY;BYDAY=MO,WE;BYHOUR=9;BYMINUTE=30", starts_on: 2027-01-04}`, timezone UTC | `upcoming_runs` 2027-01-04T09:30Z, 2027-01-06T09:30Z, 2027-01-11T09:30Z |
| 12 | `POST …/runs` on a complete loop | 201 `{session_id}`; that session has `loop_id`, `title` = loop title, `started_by` = owner, first prompt = instructions; `next_run_at` unchanged |
| 13 | `POST …/runs` while a loop session is `running` or has an unsent prompt | 409 "This loop is still running." |
| 14 | `run_due_loops`, one enabled loop due within the last scheduler tick plus five seconds | one session as in AC 12; `next_run_at` = next occurrence after now. An older due time advances the same way without opening a session |
| 15 | `run_due_loops`, a due loop that is in flight | no new session; `next_run_at` advanced |
| 16 | `run_due_loops`, a due loop whose rule has no later occurrence (`COUNT=1` already run) | a session opens; then `enabled: false`, `next_run_at: null` |
| 17 | `run_due_loops`, a disabled loop, or an enabled loop of another workspace not yet due | no session |
| 18 | `run_due_loops`, the agent has no connected runner | no session; a `loop run skipped` warning records the loop, workspace, and reason; `next_run_at` advances. Run now returns 409 with the same reason |
| 19 | an admin, `PATCH /workspaces/{slug} {timezone: "Mars/Olympus"}` / `{timezone: "America/New_York"}`; a plain member, any `timezone` | 422 on `timezone` "Choose a timezone from the list." / 200, and every enabled loop's `next_run_at` recomputed in New York time when the timezone changes; 403 |
| 19a | `run_due_loops`, a due loop whose agent or owner was removed from the workspace | no session; `enabled: false`, `next_run_at: null` |
| 19b | `PATCH {recurrence: "FREQ=DAILY;BYHOUR=9;BYMINUTE=0;UNTIL=20270105", starts_on: 2027-01-04}`, Europe/Warsaw, now 2027-01-04 10:00 UTC | `upcoming_runs` 2027-01-05T08:00Z only; the stored `recurrence` keeps `UNTIL=20270105` |
| 20 | `DELETE` a loop with two runs | 204; both sessions remain with `loop_id: null` |
| 21 | `GET …/sessions?loop_id=<id>` | only that loop's sessions, newest first |
| 22 | live (orchestrator): serve and `schedule:work` as two processes, a runner online, a loop due | the runner receives `session/prompt` within 2 s of the tick (through `runner_wake`) |
| 22a | the hub's listener reconnects | every connected runner is woken once (`RunnerRegistry::wake_all`), so a `runner_wake` lost during the gap costs no prompt |
| 23 | kit unit-free check: `fromRRule(toRRule(r))` for every `recurrencePresets` entry and the AC 11 rule | equal (Storybook story "Round trip" shows each rule and its text) |
| 24 | `describeRecurrence` | "Every hour at :15", "Every day at 9:00", "Every weekday at 9:00", "Every 2 weeks on Mon and Wed at 9:30", "Every month on the 15th at 9:00", "Every month on the last Friday at 17:00", "…, 5 times", "…, until Mar 31, 2027" |
| 25 | whole suite | `just fmt && just verify` clean, zero warnings, no failures |
| 26 | live on dev.denrei.dev | an online runner receives the scheduled prompt and the UI shows the run |
| 27 | a loop whose only session is closed with an unsent prompt; a loop whose open session is `asking` | the first is not in flight (a tick opens a run); the second is (409 on Run now) |
| 28 | an agent token, any loop route | 403 |
| 29 | a member of workspace A, `GET /workspaces/A/loops/<a loop of workspace B>` | 404 |
| 30 | an enabled loop, `PATCH {agent_id: null}`, `{instructions: "   "}`, or a `recurrence` whose `UNTIL` has passed | 422 on that field; the loop is unchanged |
| 31 | now 2027-01-04, `PATCH {starts_on: 2020-01-01}` or `POST …/preview` with it; `recurrence: "FREQ=DAILY;BYMINUTE=0;BYMINUTE=1"` | 422 on `starts_on`; 422 on `recurrence` |
| 32 | `POST …/duplicate` | 201; `title` "<title> (copy)", `enabled: false`, `owner` the caller; at 200 loops, AC 2's 422 |
| 33 | `POST …/runs` on a turned-off complete loop / on a draft with no agent | 201 / 422 on `agent_id` |


## Decisions

- A loop has its own table (DEN-509). Runs are agent sessions linked by `loop_id`. Deleting a loop preserves those sessions.
- The workspace lock serializes changes to loop ownership, membership, runner connectivity, and scheduled claims. A scheduled skip for an offline or missing runner advances the schedule and records a warning in the scheduler log.
- The timezone setting accepts IANA names. If a scheduled local time is skipped when clocks move forward, advance it by the size of the gap. If it occurs twice, run only once in the earlier occurrence.
- A title is trimmed on write. Create defaults a blank or omitted title to “Untitled loop”. PATCH rejects a blank title. An empty description clears it.
- A rule whose `UNTIL` precedes `starts_on` previews zero runs. An enabled loop still needs an upcoming run.
- A loop sync event carries its ID so clients can refresh. The runner wakes after the session transaction commits, including when the scheduler runs in a separate process.
- A server crash can leave a disconnected runner marked online in Postgres.
- A midnight DST change can lose a run in Havana, Santiago, and similar zones when `rrule` skips the day.

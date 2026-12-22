# Agents and delegation

Original spec sections: §4.9. Section numbers (§) in this file keep the original spec numbering; see the map in `README.md`.

### 4.9 Agents & delegation — P0 (core differentiator)
**Agent registry** — agents are **apps** (§4.13.1) installed with actor `app` and the `app:assignable` / `app:mentionable` scopes; one model for agents and integrations.
- Workspace admin installs or creates an agent: name, avatar, description, delivery (`webhook`, `mcp`, `channel`, `runner`), allowed projects, token(s). Agents are badged everywhere, never billable seats, cannot access settings.

**Delegation**
- Issue sidebar: *Assignee* (human, accountable) + *Agent* (delegate). Delegating without an assignee sets the delegator as assignee.
- Triggers that open an **agent session**: delegate set, @mention in a comment/page, triage rule "delegate to agent", "Generate with agent" on epic/release, a **loop run** (`loop` trigger, see `loops.md` §4.18).
- Session statuses: `idle` (no prompt in flight), `running`, `asking` (an approval is open), `error` (the last prompt failed) and `closed`; an offline runner shows beside the status.
- Activities: `thought`, `action{name, param, result}`, `elicitation{body, signal?: select|auth, options?}`, `response`, `error`, human `prompt{signal?: stop}`; ephemeral thought/action supported.
- **Plan** checklist on session; **external URLs** (agent dashboard, PR).
- Responsiveness: no activity within 10 s of a prompt shows "No answer from <agent> yet"; a session closes after the workspace's inactivity limit (3 days by default), whatever its status, and stays read-only. A session with a waiting prompt and none sent yet is the exception: the limit and deleting its runner leave it open, and the agent's next runner takes the prompt. Deleting a runner closes the agent's other sessions; removing the agent closes all of them.
- **Stop** cancels the running prompt; the session becomes `idle`.
- Conventions enforced server-side (configurable): when an agent starts, move issue to first `started` status; agent PR link auto-attaches to issue.
- **Guidance**: markdown at workspace and project level (project wins on conflict, both sent), versioned.
- **promptContext**: server-rendered from issue, parent, epic, project meta fields, environments (permanent URLs and the issue's live temporary environments, so agents can test there and capture evidence with `captured.env`), labels, apps, target release, directive thread, other threads, guidance, linked pages (titles + links).

**Delivery — how an agent learns it has work.** MCP tools alone cannot wake an idle process; four channels, details in `mcp-server.md` §4.10.1–4.10.3:

| Channel | For | Mechanism |
|---|---|---|
| Webhook | hosted agents | HMAC-signed POST `session.created` / `session.prompted` / `session.stop`; retries with backoff; must 2xx in 5 s |
| MCP | any MCP client with a session open | `agent_wait_for_work` returns an MCP **task** (Tasks extension) that completes on new work; Claude Code backgrounds it and wakes the model when it completes. Clients without Tasks: same tool as a long-poll, plus `agent_inbox`. `subscriptions/listen` on `denrei://agent/<id>/inbox` for host apps |
| Channel (P1) | a running interactive Claude Code session | `denrei mcp channel` stdio server pushes `notifications/claude/channel` events into the session and relays permission prompts to Denrei Inbox as `approval` requests. Research preview: needs `claude --channels` |
| Runner | unattended local coding agents (Claude Code, Codex, OpenHands) | `denrei agent run` daemon holds a live-sync WebSocket as the agent's user; on new session spawns the configured command (e.g. `claude -p`, `codex exec`) in the project's workspace path with promptContext + MCP config; agent reports back through MCP tools. Default for Codex, which has no inbound MCP notifications |

- **Delivery of results**: agents publish evidence (`evidence_upload_url` + `evidence_publish`) and then `criteria_update` / `todo_update` with the evidence ids; the session card summary reads e.g. "Finished · PR #88 · 3 evidence". Runner uses the same endpoints.
- Agent views: agent profile (sessions, issues touched, success/error rate), "Delegated by me" view, session list per issue.

**Session usage and issue spend.** Every session carries a `usage` record: `{ startedAt, endedAt?, activeMs, inputTokens, outputTokens, cacheReadTokens?, costUsd?, source: 'reported' | 'estimated', model? }`. `endedAt` is absent while the session runs; `activeMs` is working time, not wall time (waiting for input does not count).
- **Internal agents**: Denrei records the tokens of the run and `model` (an AI model id); `source` is `estimated` and the dollars come from the model's price (`ai-and-internal-agents.md`, Model prices).
- **External agents** report tokens, active time and optionally `costUsd` on a session update (`session_usage`, `mcp-server.md`). With `costUsd`, `source` is `reported` and the figure never changes. Without it, the cost is estimated from `model` when the price table knows that model, otherwise `costUsd` stays unset: the UI shows "–", never zero.
- An estimated cost always follows the current price table, so editing a price reprices past sessions. Sessions without a `usage` record (history from before tracking) do not count.
- **Issue spend** sums the usage of an issue's sessions in total and per agent: sessions, working time, tokens (input / output; cached input tokens are listed apart) and dollars. The dollar total is `partial` when at least one session has no cost; it then reads as a lower bound with a trailing "+" (`$4.20+`), and the section footnote says "Cost unavailable for some sessions". A running session counts with what it has reported so far. Spend is read-only; the issue UI is in `issues-and-epics.md` §4.3.

**Internal agents** — run inside Denrei on a workspace model (BYOK). They never touch code or repos. External agents are unchanged.
- Directory filter: All · Internal · External. "New agent" is a menu: create an internal agent, or install an external one.
- Create/edit (dialog): name, avatar hue, description, model ("Workspace default" or an enabled model), instructions, skills, permission and scope.
- Skills: Chat, Planning, Loops, Triage, Summaries, Writing, Work on issues. Each is a checkbox with a one-line explanation.
- Permission: Suggest only (a person applies it), Act with approval (writes wait in the inbox), Act (writes directly, logged with Undo).
- Scope: all projects, or chosen projects.
- Built-in **Denrei** (`denrei`) cannot be deleted. Its model, instructions, skills and permission can be edited. Default permission is Suggest only. Seed also includes Triage bot (Triage) and Release scribe (Writing, Summaries).
- Profile adds an Internal panel: model, skills, permission, instructions and usage this month. Sessions use the existing session view (thought, Denrei tool action, response). No terminal.
- Assignee and delegate pickers list internal agents with Work on issues. @mention lists internal agents with Chat or Writing.
- Assigning or delegating one starts a session (trigger `delegated`). Mentions use `mention`. Loop runs use `loop`.
- When AI is not set up, Create stays enabled and the dialog links to Settings → AI. Existing internal agents show "Paused: AI not set up".


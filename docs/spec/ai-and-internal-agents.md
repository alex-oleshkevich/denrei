# AI providers and internal agents

Original spec sections: §4.19 (new). Section numbers (§) in this file keep the original spec numbering; see the map in `README.md`.

### 4.19 AI providers and internal agents — P1

Denrei runs **internal agents** on a model provider the workspace connects with its own key (BYOK). An internal agent acts only through Denrei's tools: read and search the workspace, create and update issues, comment, propose plans, run loops. It never touches code or repos. External agents (Claude Code, Codex and others over MCP, webhook or runner) are unchanged; see `agents-and-delegation.md`.

**Provider.** An LLM account. Kinds: Anthropic, OpenAI, Google Gemini, OpenRouter, and OpenAI-compatible (a base URL, for Ollama or vLLM). The workspace stores a masked key hint, never the full key. Status is `connected`, `invalid`, `rate limited` or `disabled`. A key starting `sk-bad` fails the connection check and the row shows **Invalid key**.

**Internal agent.** An agent that runs inside Denrei on a provider model. The built-in agent **Denrei** is always present once any provider is configured. It powers the Assistant (⌘J), Plan mode chat, Loops, triage suggestions, summaries and writing help. Admins can create more internal agents (a triage bot, a release scribe) with their own instructions, model and skills. Denrei cannot be deleted. Its model, instructions, skills and permission can be edited. Default permission is suggest-only.

**Off state.** With no connected provider that has an enabled model, every AI entry point shows one empty state: "AI isn't set up. Connect a provider to use the assistant, planning, loops and suggestions." **Set up AI** opens Settings → AI and is only for admins (owner or admin); other members see "Ask an admin". Entry points: the Assistant, Plan chat, Loops "Run now" and schedules, triage suggestions, and the summarize actions. Disabling every provider is the same as having none.

## Settings → AI

One settings section, `?section=ai`.

**Providers.** Rows show the provider, masked key, status (Connected / Invalid key / Rate limited / Disabled) and the model count. **Add provider** picks a kind, takes an API key (and a base URL for OpenAI-compatible), and can **Test connection** before save. A successful save connects the provider and enables its catalog models. Row menu: **Rotate key** (confirm; the old key is gone, no undo), **Disable** / **Enable** (undoable), **Remove** (confirm, undoable). Remove is blocked while any internal agent is pinned to a model on that provider; the dialog shows which agent and model, and how to unblock it (change the agent's model first). Opening a row lists that provider's models with an Enabled switch, plus context window and tier (fast / standard / reasoning).


**Model prices.** Each model carries an optional price in dollars per 1M input and per 1M output tokens (Anthropic and OpenAI models are seeded with list prices; OpenAI-compatible models start without one). The provider dialog's Models list shows it as a small column (`$3 / $15 per 1M`) of two number inputs; editing saves on blur, clearing both removes the price. Inputs are disabled while the model is disabled. Cost is `(input × inputPrice + cacheRead × (cachedInputPrice ?? inputPrice) + output × outputPrice) / 1M`. A model without a price has no cost: internal agent sessions on it and external sessions that report that `model` show "–" and make the issue's spend `partial`. Prices are the only cost source for `estimated` usage, so changing one changes every estimated figure on issues and in Usage & limits going forward.
Each priced model also carries `cachedInputPrice`, in dollars per 1M cached input tokens: Anthropic models seed it at 10% of their input price, OpenAI models at their published cached-input price, and every other model carries `null`, meaning cached input gets no discount and is charged at the full input price.
**Defaults.** Three selects, each listing only enabled models on connected providers:

| Select | Used for | Tier |
|---|---|---|
| Chat & assistant | Assistant and @mentions | standard |
| Planning | Plan mode | reasoning |
| Background | Loops, triage, summaries | fast |

**Not set** clears that default. A model on a disabled provider is not listed.

**Usage & limits.** Month-to-date tokens and estimated cost, per provider and per agent. A monthly budget (empty means no limit) and **When reached**: pause background work, or pause all. Reaching the budget sets the workspace over budget: background runs pause, and an inbox item appears ("Monthly AI budget reached" / "Background AI work is paused."). Raising the budget above the month's spend clears the over-budget state. The background gate's reason is **Monthly AI budget reached**. Pause-all uses that same reason on every role.

**Data.** An explainer that prompts and the issue, page and release text an internal agent reads are sent to the provider that runs the model. Switch **Allow internal agents to read private projects**, default off.

## Gate

Callers ask whether AI can run for a role.

| Situation | Ready | Reason |
|---|---|---|
| No provider, or none connected | no | No AI provider connected |
| Every provider disabled | no | All providers are disabled |
| Connected, but no enabled model | no | No enabled model |
| Over budget, background role (or any role when pause-all) | no | Monthly AI budget reached |
| Otherwise | yes | — |

A connected provider with at least one enabled model is "AI ready" even when the month is over budget. Over budget only blocks the background role, unless the policy is pause-all.

## Internal agents

Directory, create/edit, skills, permission and assignment are specified here so the settings contract and the agent contract stay in one place. The agents directory UI is in `agents-and-delegation.md`.

**Directory.** Filter or tabs: All · Internal · External. Internal rows carry an Internal pill and their model. **New agent** is a menu: Create internal agent, or Install external agent (the existing flow).

**Create / edit.** Name, avatar hue, description, model (Workspace default, or a specific enabled model), instructions, skills, permission and scope.

| Skill | What it lets the agent do |
|---|---|
| Chat | Answer in the assistant and in @mentions |
| Planning | Plan mode: diagrams, breakdowns |
| Loops | Can be chosen as a loop's runner |
| Triage | Suggest labels, assignee, project, duplicates |
| Summaries | Issue, epic and release summaries; inbox digest |
| Writing | Improve descriptions, draft acceptance criteria, release notes |
| Work on issues | Can be assigned or delegated; works through Denrei tools only |

**Permission.** Suggest only: proposals need a human click. Act with approval: writes are queued as approval requests in the inbox. Act: writes directly, and each write is logged with Undo.

**Scope.** All projects, or chosen projects.

**Profile.** The same profile page as external agents, plus an Internal panel: model, skills, permission, instructions, and usage this month. Sessions use the existing session view. Activity kinds are thought, action (a Denrei tool), response and elicitation. There is no terminal.

**Assignment and mentions.** Internal agents appear in the assignee and delegate pickers when they have Work on issues, and in @mention when they have Chat. Assigning one starts a session that produces a short plan and a comment, plus proposals according to its permission.

## Where internal agents show up

- **Assistant (⌘J).** An agent picker in the composer header (default Denrei; lists internal agents with Chat) and a model chip for the effective model. Read-only for non-admins. Off state applies.
- **Plan mode.** Runs with the default internal agent that has Planning. The chat header names it. Off state applies.
- **Loops.** The editor has a **Runs as** select of internal agents with Loops. Runs record agent, model and tokens. **Run now** is disabled in the off state, with the reason shown. Over budget disables background runs the same way.
- **Triage.** The selected issue shows a Suggestions block (labels, assignee, project, priority, and a possible duplicate with a similarity score) when an internal agent has Triage. Each suggestion has Accept. Accept all is A. Dismiss removes one. Auto-apply above high confidence is off by default, per agent.
- **Summaries.** ⌘K Summarize issue (thread and activity, with sources). Epic pages can Draft update into the editor. The inbox can carry a daily digest from Denrei, turned off in Notifications.
- **Writing.** The document editor's `/ai` menu offers Improve writing, Draft acceptance criteria and Make shorter, as an inline accept/discard suggestion. Release notes Generate uses the writing agent.
- **Approvals.** Under Act with approval, writes appear as inbox items: "Denrei wants to set label Bug on MOB-12", with Approve and Decline.

Usage from any of these is recorded against the agent, model, token count, estimated cost and role (chat, planning or background), and shows up in Settings → AI.

An internal agent's session also stores a `usage` record (tokens, active time, `model`, priced as above), which feeds issue spend (`agents-and-delegation.md`, Session usage and issue spend).

## Seed

Anthropic connected with three models (Haiku, Sonnet, Opus), OpenAI connected, defaults set (chat Sonnet, planning Opus, background Haiku), month-to-date usage on both providers, budget $200.

## Out of scope

Fine-tuning, embeddings and vector indexes. Per-user keys. Tool marketplaces. Agents writing code (that is external agents). Prompt versioning. Streaming token meters in chat.

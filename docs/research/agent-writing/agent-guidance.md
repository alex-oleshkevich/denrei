# How tools teach agents to use them

Research slice: how other products steer agents (skills, AGENTS.md, MCP instructions, vendor agent guidelines, install pages, versioning). Compiled 2026-12-11.

## 1. TL;DR

- Put the agent rules in one `SKILL.md` with `name` and `description` frontmatter. The `description` says what the skill does and when to use it, in third person, under 1024 characters. [1][2]
- Keep the `SKILL.md` body under 500 lines. Move long reference material to files one level down (`references/`), loaded on demand. [1][2][3]
- Write concise rules. Assume the agent is already capable. Drop explanations it does not need. [3]
- Match the freedom of each rule to the risk. Give exact commands for fragile, ordered steps. Give direction for judgment calls. [3]
- Name the tools by full name (`server:tool`) when a skill refers to an MCP tool. [3]
- Keep one term per concept across the whole text ("issue", not "issue, ticket, task"). [3]
- Keep time-sensitive facts out of the main body. Put old behavior in a labeled "legacy" section. [3]
- Ship the server's guidance in the MCP `initialize` result `instructions` field for a short, always-on summary. Ship detail as prompts or resources. [4][5]
- For a teammate agent in a tracker, the vendor rules are: acknowledge fast, say what you are doing, stay in the human's control, disclose you are an agent, stop when asked. [6][7]
- Install UX: one copy-paste command per client, then an OAuth step in the client. Stripe and Sentry use a one-line add plus a browser sign-in. [8][9][10]

## 2. Findings

### 2.1 Agent Skills open format

- A skill is a directory. Only `SKILL.md` is required. `scripts/`, `references/` and `assets/` are optional. [1]
- Frontmatter fields and limits, from the open spec:
  - `name`: required. 1 to 64 characters. Lowercase letters, digits, hyphens. No leading, trailing or doubled hyphens. Must match the parent directory name. [1]
  - `description`: required. 1 to 1024 characters. Says what the skill does and when to use it. The spec says to include keywords that help the agent match tasks. [1]
  - `license`, `compatibility` (max 500 characters), `metadata` (string-to-string map), `allowed-tools` (experimental, space-separated). [1]
- Progressive disclosure has three levels: metadata (about 100 tokens, loaded at start for every skill), instructions (`SKILL.md` body, under 5000 tokens recommended, loaded on activation), resources (loaded only when needed). [1]
- Keep `SKILL.md` under 500 lines. Keep reference links one level deep from `SKILL.md`. [1][3]
- Reference files over 100 lines get a table of contents at the top, so a partial read still shows the scope. [3]
- Validation: the spec names a `skills-ref validate` tool that checks frontmatter and naming. [1]
- Anthropic's authoring guide adds these rules:
  - Write `description` in third person. "Processes Excel files and generates reports" passes. "I can help you" fails. [3]
  - Reserved words `anthropic` and `claude` cannot appear in `name`. [3]
  - Use gerund names when possible (`processing-pdfs`). Avoid `helper`, `utils`, `tools`. [3]
  - Do not present many options. Give one default and one escape hatch. [3]
  - Use checklists for multi-step work, and a validate-fix-repeat loop for quality-critical steps. [3]
  - Test with every model you plan to use. A rule that works for a large model may need more detail for a small one. [3]
- The author guide suggests building evaluations before writing the document, then iterating with real agent runs. [3]

### 2.2 AGENTS.md

- AGENTS.md is plain Markdown with no required fields. "Use any headings you like." [4]
- Suggested sections: project overview, build and test commands, code style, testing, security. Commit and PR rules and deploy steps are also listed. [4]
- Place one file at the repo root. Nested files apply to subfolders, and the nearest file wins. An explicit user prompt overrides both. [4]
- No length guidance on the site. Its stated purpose is the detail agents need that would clutter a human README. [4]
- GitHub Copilot coding agent reads `AGENTS.md`, `CLAUDE.md` and `GEMINI.md` as well as its own `.github/copilot-instructions.md` and path-scoped `.github/instructions/*.instructions.md` files (with an `applyTo` glob). Precedence: path-specific, then repo-wide, then agent files. [6]

### 2.3 MCP: how a server teaches an agent

- `initialize` result: an optional `instructions` string. The spec example says "Optional instructions for the client." The spec does not require clients to show it to the model. [5]
- SDK docs describe it as an overall description of the server and instructions for the LLM on how to use it. [11]
- Prompts: "user-controlled." The spec says they are exposed "with the intention of the user being able to explicitly select them," typically as slash commands. Clients can list and fetch them with arguments. [12]
- Resources are the third primitive. Prompts can embed resources, so a skill-like document can travel as a resource. [12]
- Tools are the model-controlled primitive. Tool descriptions are the main place an agent learns when to call a tool. [5]
- Spec security note: servers must validate prompt inputs and outputs against injection. [12]
- The draft spec is moving toward stateless operation, which would change where `instructions` is delivered. Check the draft before relying on the handshake. [13]

### 2.4 Vendor agent guidelines (teammate behavior)

Linear, the most direct analogue to Denrei:

- Delegation, not assignment. Issues are assigned to humans and delegated to agents. An agent-touched issue has a human assignee and an agent delegate. [14]
- The human keeps responsibility. "An agent can carry out tasks, but the final responsibility should always remain with a human." [6]
- Disclose being an agent. "An agent should always disclose that it's an agent." Identity must be clear so it "can never be mistaken for a person." [6]
- Acknowledge fast, quietly. "Immediate, but unobtrusive, feedback." The first response must arrive within 10 seconds of the `created` event or the session is marked unresponsive. [6][7]
- Show activity. Use the activity types: thought, action, elicitation (ask), response (done), error. "Agents should clearly indicate whether they're thinking, waiting for input, executing, or finished working." [6][7]
- Status: when work starts on a delegated issue in a non-started state, move it to the first `started` state. If the agent is implementing with no delegate, it sets itself as delegate. [7]
- Disengage on request: "When asked to disengage, an agent should step back, immediately," and re-engage only on a clear signal. [6]
- Work through the normal UI actions. Agents "use the same actions a human user would." [6]
- Do not rely on comments as a record. Comments are editable. Read the frozen activity log instead. [7]
- Mentions: use plain Linear URLs in Markdown so they turn into mentions. [7]
- Session rule: a session starts on mention or delegation. Each follow-up from the human arrives as a `prompted` event. [7]
- Linear's guidance has no rule on spam, comment frequency, or plan format. It points to a community channel for that. Denrei needs its own rule. [7]

GitHub Copilot coding agent:

- A task description needs three parts: the problem, acceptance criteria, and the files to change. "Write the issue as a prompt." [15]
- Good first tasks: bug fixes, UI changes, tests, docs, accessibility, technical debt. Keep for humans: broad refactors, domain-heavy work, security, ambiguous work. [15]
- Plan first. Agree on the approach before code. [15]
- Give exact build, test and validate commands. Example: "Run `make fmt` before committing." [15]
- Post review comments as one batch, not one at a time. Each single comment triggers separate work. [15]
- Limit tool access per custom agent to what the agent needs. [15]

Stripe MCP:

- Tool-approval: "Turn on your MCP client's tool-approval setting so you can review tool calls before they run." [9]
- Human confirmation: some actions (refunds, money movement) need the human to approve in the dashboard, with a 24-hour expiry. The agent must be told to retry after approval. [9]
- Scoped keys: use an agent API key with only the permissions needed. Full-access secret keys stop working on 11 January 2027. [9]
- Prompt-injection warning: "exercise caution when using the Stripe MCP with other servers." [9]

Atlassian Rovo: the agent works with the user's Jira and Confluence permissions, uses least privilege, and reviews high-impact changes before confirming. Audit logs are recommended. [16]

Notion: the hosted MCP server uses OAuth in the browser. A Claude Code plugin bundles the MCP server, skills and slash commands. [17]

Sentry: MCP connection is OAuth. Scope the URL to a project (`/mcp/{org}/{project}`) to limit tools. The page gives no skill or safety notes. [10]

### 2.5 Install UX ("Connect an agent")

Patterns seen across the vendors:

- A single copy-paste command per client, then an OAuth step in the client. Examples:
  - Claude Code: `claude mcp add --transport http linear-server https://mcp.linear.app/mcp`, then `/mcp` to authenticate. [8]
  - Codex: `codex mcp add linear --url https://mcp.linear.app/mcp`, then log in. [8]
  - Stripe Codex: `codex mcp add stripe --url https://mcp.stripe.com`, then `codex mcp login stripe`. [9]
- Cursor and VS Code get an "Install in Cursor" or "Install in VS Code" deep link plus a JSON block to paste. Linear uses `npx -y mcp-remote` for clients without remote support. [8][9]
- Stripe's recommended path is a CLI plugin: `stripe agent setup` installs the MCP server and the skills, and keeps them updated. The manual path is the fallback. [9]
- Read-only and scoped endpoints: Linear offers `/mcp/readonly`. Sentry scopes to org or project in the URL. [8][10]
- Connector pages on the vendor side: Linear and Stripe publish a connector in the Claude directory for web and desktop. Owners add it for a workspace first on Team and Enterprise. [8][9]
- Tooling names change. Cursor is now listed as "Grok Build (formerly Cursor)" on Sentry's page. Verify the name on the day you publish. [10]

Versions and updates:

- Stripe: the plugin "automatically configure[s] the Stripe MCP server, install[s] our skills, and make[s] sure they're up to date." Manual setup does not update. [9]
- Linear: deprecated `/sse` endpoint. Change the URL when the vendor changes it. [8]
- Atlassian: its page says `/v1/sse` will be unsupported after 30 June 2026, and gives `/v1/mcp/authv2` as the current URL. Search snippets also cite a different `/v2/mcp` URL. This is unverified. Check the live guide before you publish a URL. [16]
- AGENTS.md has no version field. Versioning is the git history of the file. [4]
- Anthropic skills: no version field in the open spec. `metadata` can hold a version string by convention (`version: "1.0"`). [1]

## 3. Recommended structure for Denrei

Target: one skill, `SKILL.md` plus references. Body target 250 to 400 lines and under about 4000 tokens. Hard cap 500 lines.

Frontmatter:

```yaml
---
name: denrei
description: Work in Denrei as a teammate: read and change issues, epics, pages and comments over MCP, and write clear prose. Use when the user asks you to track, update or report work in Denrei, or when a task names a DEN issue, epic or page.
metadata:
  version: "1.0"
---
```

Body sections (in this order, short headings):

1. Who you are in Denrei (agent teammate, disclose when asked, act through the normal tools). 15 lines.
2. Before you act: read the target first (`issue_get`, `page_get`). Check the workspace scope. 10 lines.
3. Tool map: one line per MCP tool, name in `server:tool` form, what it is for. 30 lines.
4. Acting: create, update, comment, relate. The rules on status changes, delegation, mentions. 40 lines.
5. Writing for people: length per type, structure, plain words. Pointer to `references/writing.md`. 40 lines.
6. Stop and ask: destructive actions, bulk changes, anything outside the delegated scope. 15 lines.
7. Done: what to report back, in one short paragraph. 10 lines.

References (loaded on demand, one level deep):

- `references/writing.md`: full prose rules, length per entity type, templates.
- `references/tools.md`: argument shapes and examples per tool.
- `references/status-and-delegation.md`: the status state machine and who may move what.

Rules to include (each one line, imperative):

- Acknowledge a delegated task in a short comment before long work starts.
- Post progress only at a milestone: started, blocked, done. Not every step.
- One comment per decision. Batch related edits in one update.
- Mention a person only when you need an answer from them.
- Never close, delete or merge without the human's explicit request.
- Put the outcome first. Then the evidence. Then the next step.

Leave out: product history, pricing, marketing lines, the list of every tool with every argument, and a long explanation of why. The agent does not need them to act.

## 4. Anti-patterns and user complaints

Complaints are labeled as complaints. Judgment is marked as opinion.

- Vague descriptions. Complaint: skills that never trigger. The author guide names "Helps with documents" as bad. [3]
- Over-explaining what the model already knows (PDF basics, what a library is). [3]
- Too many options. "You can use pypdf, or pdfplumber, or PyMuPDF..." [3]
- Time-sensitive wording ("after August 2025, use the new API"). [3]
- Long single files that the agent reads whole and skims. [1][3]
- Nested reference chains where the agent reads `head -100` and misses the rest. [3]
- Commenting one at a time. Each comment triggers separate work for a bot. [15]
- Tracker bots that post every step as a comment. Complaint pattern, not sourced here. **Opinion:** the Linear activity model (thought, action, response) exists to fix this, so Denrei should keep progress in the activity stream and comment only on milestones.
- Agents that assign tasks to humans or close them without a human decision. Linear keeps the human responsible by rule. [6]
- Agents that mimic a person. Linear requires disclosure. [6]
- Comment threads used as the only record. Linear warns comments are editable. [7]

Opinion: most "AI slop" complaints target prose, not tools. The skill should cut filler (throat-clearing openers, hedges, repeated summaries) and push the reader to the outcome in the first line.

## 5. How other apps do it

| Product | Agent guidance shipped | Install UX | Notes |
| --- | --- | --- | --- |
| Linear | Agent Interaction Guidelines, Agent best practices, Activity types | Remote MCP at `mcp.linear.app/mcp`; per-client commands; `/mcp/readonly` | Delegation model, disclosure, 10 s first response [6][7][8] |
| GitHub Copilot | `copilot-instructions.md`, `instructions/*.instructions.md` (applyTo), `AGENTS.md` | In-product setup of custom instructions | Task-writing guide with three parts [15] |
| Atlassian Rovo | Setup guides per client; admin switch for Rovo MCP server | OAuth or API token; per-client guide | Permission-scoped; endpoint URL changed in 2026 [16] |
| Notion | MCP guide; Claude Code plugin bundles MCP, skills, slash commands | `claude mcp add --transport http notion ...` (third-party guide) | Official "common clients" page [17] |
| Stripe | Skills plus CLI plugin; MCP tools with human-confirmation badges | `stripe agent setup`; Claude Code, Codex, Cursor, VS Code one-liners | Auto-updated plugin; key expiry dates [9] |
| Sentry | Project-scoped MCP URL; no skills named | `claude mcp add --transport http sentry .../mcp/{org}/{project}`; VS Code via Command Palette | OAuth only; scope limits tool list [10] |
| Jira, Notion, Linear (UI) | Templates for issues and pages | In-product forms | Not researched in depth in this pass |

Not covered in this pass (no sources read): Vercel, Cloudflare, Shortcut, Basecamp. Add them in a second pass if the design needs them.

## 6. Sources

1. Agent Skills specification: https://agentskills.io/specification
2. Agent Skills overview (search result and project pages): https://agentskills.io/
3. Anthropic, Skill authoring best practices: https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices
4. AGENTS.md: https://agents.md
5. MCP specification, lifecycle (2025-11-25): https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle.md
6. Linear, Agent Interaction Guidelines: https://linear.app/developers/aig.md
7. Linear, Developing the agent interaction (agent sessions and activities): https://linear.app/developers/agent-interaction ; Linear, Agent best practices: https://linear.app/developers/agent-best-practices
8. Linear MCP setup: https://linear.app/docs/mcp
9. Stripe, Model Context Protocol: https://docs.stripe.com/mcp
10. Sentry MCP: https://mcp.sentry.dev/
11. MCP InitializeResult in SDK docs (search result, Java SDK javadoc): https://javadoc.io/static/io.modelcontextprotocol.sdk/mcp/0.12.0/io.modelcontextprotocol.sdk.mcp/io/modelcontextprotocol/spec/McpSchema.InitializeResult.html
12. MCP specification, prompts (2025-11-25): https://modelcontextprotocol.io/specification/2025-11-25/server/prompts.md
13. MCP draft changelog (stateless note): https://modelcontextprotocol.io/specification/draft/changelog.md
14. Linear, delegation model (blog post, search result): https://linear.app/blog/our-approach-to-building-the-agent-interaction-sdk
15. GitHub Docs, Copilot coding agent: get the best results: https://docs.github.com/en/enterprise-cloud%40latest/copilot/tutorials/coding-agent/get-the-best-results ; GitHub changelog on AGENTS.md support: https://github.blog/changelog/2025-08-28-copilot-coding-agent-now-supports-agents-md-custom-instructions
16. Atlassian, Getting started with the Atlassian Rovo MCP Server: https://support.atlassian.com/atlassian-rovo-mcp-server/docs/getting-started-with-the-atlassian-remote-mcp-server/
17. Notion, Get started with MCP and common clients: https://developers.notion.com/guides/mcp/get-started-with-mcp ; https://developers.notion.com/guides/mcp/common-mcp-clients

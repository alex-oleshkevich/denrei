# How products ship an agent skill to Claude Code, Codex and other agents

Researched 2026-12-14 for the Denrei agent skill (`resources/agent-skill/denrei/`, a SKILL.md plus
`references/*.md`). Every claim ends with its first-party URL. Text marked **Opinion** is a judgment,
not a sourced fact. Text marked **Unverified** could not be confirmed from a primary source.

## 1. Short answer

- Ship the skill as a plugin in a git marketplace repo. One repo serves Claude Code
  (`claude plugin marketplace add`), Codex (`codex plugin marketplace add`) and every other agent
  (`npx skills add owner/repo`). Cloudflare, Supabase and Stripe do this.
- Do not make users download an archive and untar it. The tools above give one command, updates and
  a lock or cache, which a `curl | tar` gives none of.
- Denrei has no public git remote yet, and instances differ in version. Bridge both with two
  instance-served routes: the MCP Skills extension (SEP-2640, Final, supported by Claude Code in
  beta) and a `/.well-known/` skills index that `npx skills add https://<instance>` reads. Both ship
  the skill that matches that instance.
- Put the three or four rules an agent must never miss in the MCP server `instructions` field. It
  works with no install in both Claude Code (4,096 characters) and Codex (first 512 matter most).
- Keep the instance URL out of the plugin. The "Connect an agent" page already prints the per
  instance `claude mcp add` and `codex mcp add` lines; the plugin carries only the skill.

## 2. Claude Code plugins and marketplaces

- A plugin is a directory of skills, agents, hooks and MCP servers that Claude Code installs and
  loads as one unit. https://code.claude.com/docs/en/plugins
- A plugin can bundle skills (`skills/<name>/SKILL.md`), commands, agents, hooks, MCP servers
  (`.mcp.json`), LSP servers, output styles, themes, monitors and a `bin/` folder.
  https://code.claude.com/docs/en/plugins/components.md
- Only `name` is required in `.claude-plugin/plugin.json`; the manifest itself is optional.
  https://code.claude.com/docs/en/plugins/manifest-reference.md
- Claude Code does not load a `CLAUDE.md` at the plugin root; instructions must be a skill.
  https://code.claude.com/docs/en/plugins/components.md
- A marketplace is a directory or repo with `.claude-plugin/marketplace.json` (required: `name`,
  `owner`, `plugins`). Each entry has `name` and `source`. https://code.claude.com/docs/en/plugins/marketplace-reference.md
- Add commands. Forms accepted by `/plugin marketplace add` and `claude plugin marketplace add`: GitHub
  `owner/repo` (with `#ref`), any git URL, a local path, or a hosted `https://` `marketplace.json`.
  https://code.claude.com/docs/en/plugins/install.md
  - `/plugin marketplace add your-org/plugins#v1.2.0`
  - `/plugin marketplace add https://example.com/marketplace.json`
- Install commands: `/plugin install deploy-helper --marketplace your-org/plugins` adds the
  marketplace and installs in one command (v2.1.275+); the shell form is
  `claude plugin install deploy-helper --marketplace your-org/plugins` (v2.1.292+).
  https://code.claude.com/docs/en/plugins/install.md
- A repo with one plugin installs directly from a git address: `/plugin install your-org/deploy-helper`
  (v2.1.337+). https://code.claude.com/docs/en/plugins/install.md
- Hosting a marketplace without git: a bare `marketplace.json` URL works, but relative-path plugin
  sources fail there. Each entry needs a self-contained source such as `github` or an `archive` zip
  over HTTPS, pinned with `sha256`. Limits: 5 MiB for the JSON, 256 MiB for the zip.
  https://code.claude.com/docs/en/plugins/host-marketplace.md
- Plugin source types: relative path, `github`, `url` (any git), `git-subdir`, `npm`, `archive`,
  `command`. `ref` and `sha` pin git sources. https://code.claude.com/docs/en/plugins/marketplace-reference.md
- Updates. Auto-update is on by default only for Anthropic's official marketplaces and claude.ai
  marketplaces; it is off for every third-party marketplace until a user or admin turns it on. Without
  it, users run `/plugin marketplace update <name>` or `claude plugin update <plugin>@<name>`.
  https://code.claude.com/docs/en/plugins/install.md and https://code.claude.com/docs/en/plugins/host-marketplace.md
- A user gets a new copy only when the computed version changes. Set `version` and bump it every
  release, or omit `version` so the commit SHA is the version. https://code.claude.com/docs/en/plugins/host-marketplace.md
- Scopes. User scope writes `enabledPlugins` to `~/.claude/settings.json`; project scope writes to the
  committed `.claude/settings.json`; local scope writes to `.claude/settings.local.json`. Local
  overrides project overrides user. https://code.claude.com/docs/en/plugins/install.md
- Teams. In a repo's `.claude/settings.json`, `extraKnownMarketplaces` registers a marketplace and
  `enabledPlugins` turns plugins on. Marketplaces register only after the contributor trusts the
  folder, and `enabledPlugins` does not install: each contributor still runs
  `claude plugin install <name>@<marketplace> --scope project` once. https://code.claude.com/docs/en/plugins/org.md
  ```json
  {
    "extraKnownMarketplaces": {
      "your-marketplace": { "source": { "source": "github", "repo": "your-org/your-marketplace" } }
    },
    "enabledPlugins": { "code-formatter@your-marketplace": true }
  }
  ```
  `claude plugin marketplace add your-org/your-marketplace --scope project` writes this file.
  https://code.claude.com/docs/en/plugins/host-marketplace.md
- Per-user values. `userConfig` in `plugin.json` prompts for values such as an endpoint, and
  `${user_config.KEY}` is substituted into MCP server `url`, `headers`, LSP config and skill content.
  https://code.claude.com/docs/en/plugins/manifest-reference.md
- Plugin MCP servers appear as `plugin:<plugin>:<server>`; their tools are
  `mcp__plugin_<plugin>_<server>__<tool>`. https://code.claude.com/docs/en/plugins/components.md
- Plain skills also work without a plugin: `~/.claude/skills/<name>/SKILL.md` (personal) or
  `.claude/skills/<name>/SKILL.md` (project, commit it). Plugin skills are namespaced
  `/plugin-name:skill-name`. https://code.claude.com/docs/en/skills.md

## 3. OpenAI Codex

- Skill locations: `$CWD/.agents/skills`, `$REPO_ROOT/.agents/skills`, `$HOME/.agents/skills`,
  `/etc/codex/skills`, plus system skills bundled with Codex (including `skill-creator` and
  `skill-installer`). https://learn.chatgpt.com/docs/build-skills (redirect target of
  https://developers.openai.com/codex/skills)
- Install: `$skill-installer linear` installs a curated skill from https://github.com/openai/skills.
  The page names no git URL or HTTPS URL install command for other sources.
  https://learn.chatgpt.com/docs/build-skills
- Plugins distribute skills "through the universal plugin directory shared by ChatGPT and Codex".
  https://learn.chatgpt.com/docs/build-skills
- Plugin format: a root `plugin.json`, skills at `skills/<name>/SKILL.md`, MCP servers in a root
  `mcp.json` with a `type` (for example `streamable-http`) and `url`. A legacy
  `.codex-plugin/plugin.json` still works. https://developers.openai.com/plugins/build/plugins
- Marketplace commands. https://developers.openai.com/plugins/build/plugins
  ```
  codex plugin marketplace add owner/repo
  codex plugin marketplace add owner/repo --ref main
  codex plugin marketplace add https://github.com/example/plugins.git --sparse .agents/plugins
  codex plugin marketplace upgrade [marketplace-name]
  ```
- Hosting is a git repo (GitHub shorthand, HTTP(S) or SSH git URL) or a local directory. The docs do
  not describe serving `marketplace.json` over a plain HTTP URL. https://developers.openai.com/plugins/build/plugins
- Updates for git marketplaces: `codex plugin marketplace upgrade`. https://developers.openai.com/plugins/build/plugins
- Real install line from a vendor: `codex plugin marketplace add cloudflare/skills` then
  `codex plugin add cloudflare@cloudflare`; start a new session after. https://github.com/cloudflare/skills
- Codex MCP: HTTP servers go in `[mcp_servers.<name>]` with `url`; `codex mcp add example --url
  https://mcp.example.com --oauth-client-id my-client`. https://learn.chatgpt.com/docs/extend/mcp.md?surface=cli
- Unverified: a `codex plugin install` or skill install from an arbitrary HTTPS URL. The docs list
  "Import and sync plugins from GitHub" in navigation but that page was not read.

## 4. The Agent Skills standard (agentskills.io)

- The spec defines a skill directory (`SKILL.md` plus optional `scripts/`, `references/`, `assets/`)
  and frontmatter: `name` (must match the directory name), `description`, optional `license`,
  `compatibility`, `metadata`, `allowed-tools`. https://agentskills.io/specification
- `metadata` is a string-to-string map; the spec example puts `version: "1.0"` there. There is no
  top-level `version` field. https://agentskills.io/specification
- The spec defines no install, registry, versioning or discovery mechanism. Its page index lists only
  the home, specification, client showcase, creation guides and a guide to adding skills support to
  an agent. https://agentskills.io/llms.txt
- It ships a validator: `skills-ref validate ./my-skill`. https://agentskills.io/specification

## 5. Cross-agent installers

### 5.1 `npx skills` (vercel-labs/skills)

- Supports "OpenCode, Claude Code, Codex, Cursor, and 75 more"; pick with `-a`; project install by
  default, `-g` for global. https://github.com/vercel-labs/skills
- `skills add` sources, from the command reference: GitHub shorthand, pinned `owner/repo@v1.2.3`,
  GitHub/GitLab/Azure Repos URLs, any git URL, a "well-known site" (`npx skills add example.com`,
  which reads `/.well-known/agent-skills/index.json`), a direct download (a `SKILL.md`, `.zip`,
  `.tar`, `.tar.gz` or `.tgz` URL) and a local path. https://github.com/vercel-labs/skills/blob/main/docs/commands.md
- So it does install from an arbitrary HTTPS URL, with no git. Direct downloads are tried after
  well-known discovery. https://github.com/vercel-labs/skills/blob/main/docs/commands.md
- Updates: `npx skills check` and `npx skills update`. Project installs are recorded in
  `skills-lock.json` (commit it; restore with `npx skills install`). For git sources `update` moves
  the recorded commit; direct downloads are reinstalled when the content hash differs. Signed URLs
  with query strings are not recorded. https://github.com/vercel-labs/skills and its commands.md
- Unverified: how `update` detects change for well-known sources. The docs do not say.
- Path mismatch to watch: the vercel docs name `/.well-known/agent-skills/index.json`, while Stripe
  publishes `https://docs.stripe.com/.well-known/skills/index.json` and tells users to run
  `npx skills add https://docs.stripe.com`. Which paths the CLI reads was not confirmed.
  https://docs.stripe.com/skills.md

### 5.2 Microsoft APM

- "An open-source, community-driven dependency manager for the agent supply chain." Manifest
  `apm.yml`, lockfile `apm.lock.yaml` with a commit and SHA-256 per package. https://github.com/microsoft/apm
- Targets: Copilot, Claude Code, Grok Build, Cursor, OpenCode, Codex, Gemini CLI, Windsurf, Kiro,
  Pi. https://github.com/microsoft/apm
- Packages come from git (GitHub, GHE, Azure DevOps, GitLab, "a plain git URL"). The README documents
  no arbitrary HTTPS archive install; HTTPS URLs appear only for remote MCP servers. Commands:
  `apm install vercel-labs/agent-skills`, `apm install ... --skill <name>`,
  `apm marketplace add anthropics/claude-code`. https://github.com/microsoft/apm
- The README documents no general package update command; it points to Dependabot or Renovate PRs.
  https://github.com/microsoft/apm
- Denrei's own repo already uses APM (`apm.yml`, `apm.lock.yaml`), which is why it matters here.

### 5.3 Other

- Vercel's own plugin installs with `npx plugins add vercel/vercel-plugin` for its supported tools.
  https://github.com/vercel/vercel-plugin
- Stripe's CLI does the setup: `stripe agent setup` configures plugin, MCP and skills for the agents it
  finds. https://docs.stripe.com/building-with-llms

## 6. MCP itself

### 6.1 Server `instructions`

- Claude Code: server instructions load at session start; with tool search on, "only tool names and
  server instructions load". Instructions are cut at 4,096 characters (raise with
  `CLAUDE_CODE_MAX_MCP_DESCRIPTION_LENGTH`); "put critical details near the start".
  https://code.claude.com/docs/en/mcp.md
- Codex reads the `instructions` field from initialization "as server-wide guidance alongside the
  server's tools" and says to keep the first 512 characters self-contained.
  https://learn.chatgpt.com/docs/extend/mcp.md?surface=cli
- OpenAI says to use it for guidance across tools, such as required tool sequences or shared rate
  limits, and not to repeat each tool description. https://developers.openai.com/plugins/build/mcp-server.md
- **Opinion**: this is a floor, not a replacement. Four KB holds the rules, not
  `references/*.md`.

### 6.2 Skills over MCP (SEP-2640)

- Official extension `io.modelcontextprotocol/skills`; SEP-2640 is Final. A server exposes skills
  through the Resources primitive: it declares the `resources` capability and the extension, and
  implements `skills/list` and `skills/get`; files are read with `resources/read`, conventionally as
  `skill://<name>/SKILL.md`. https://modelcontextprotocol.io/extensions/skills/overview
- Each listed skill carries a manifest of every file with a SHA-256 digest and size; hosts must verify
  them, and approval binds to the digests, so a changed file asks for approval again. Servers should
  stay under 512 files and 16 MiB per skill. https://modelcontextprotocol.io/extensions/skills/overview
- The extension uses protocol revision `2026-07-28` or later (examples say so).
  https://modelcontextprotocol.io/extensions/skills/overview
- The format stays the Agent Skills spec; the extension defines only discovery and retrieval.
  https://modelcontextprotocol.io/extensions/skills/overview
- Claude Code supports it as a public beta from v2.1.331: skills show as `<server>:<skill>`, for
  servers you add, plugin servers and connectors. https://code.claude.com/docs/en/mcp.md
  Limits and conditions on that page:
  - Not in cloud sessions, `claude -p`, GitHub Actions or the Agent SDK; needs a direct Anthropic
    connection and feature-flag fetching on.
  - Off by default on Team and Enterprise `/login` until an owner enables it; plugin servers need
    `disableDirectMcpSkills: false` in managed settings.
  - Frontmatter `allowed-tools`, `hooks`, `model` and others are ignored; `!` commands do not run.
  - 100 skills per server shown, 100 KB per text file, 400 KB per skill for scanned skills.
  - Auto mode loads without a prompt; manual mode prompts, with "Allow this version".
- Anthropic's guidance for a vendor with both a plugin and an MCP server: put a skill in the plugin
  when it is the same for every user; serve it from the server when it depends on the user's account
  with your service. Do not put one skill in both, or it shows twice. https://code.claude.com/docs/en/mcp.md
  **Opinion**: a skill that depends on the instance version is the same case as an
  account-dependent one.
- Codex: the MCP client matrix lists Claude Code, Codex and others with no mark in the Skills column;
  ChatGPT is "Partial" with a link to a section that was not found on the page it points to.
  Treat Codex support as **unverified**.
  https://modelcontextprotocol.io/extensions/client-matrix.md and
  https://developers.openai.com/plugins/build/mcp-server.md (no skills section found)
- The matrix is community-maintained and shows no mark for Claude Code even though Claude Code's own
  docs document support, so the matrix lags. https://modelcontextprotocol.io/extensions/client-matrix.md

## 7. How real products ship it

| Product | Skill and plugin install, quoted | MCP line | Source |
|---|---|---|---|
| Cloudflare | `/plugin marketplace add cloudflare/skills` then `/plugin install cloudflare@cloudflare`; Codex: `codex plugin marketplace add cloudflare/skills` then `codex plugin add cloudflare@cloudflare`; others: `npx skills add https://github.com/cloudflare/skills`. One repo holds `.claude-plugin/`, `.codex-plugin/`, `.agents/plugins/`, `.cursor-plugin/`, `skills/`. | bundled in plugin | https://github.com/cloudflare/skills |
| Supabase | `npx skills add supabase/agent-skills`; Claude Code: `claude plugin marketplace add supabase/agent-skills` then `claude plugin install supabase@supabase-agent-skills`. README gives no Codex steps. | separate | https://github.com/supabase/agent-skills |
| Stripe | Plugin "(Recommended)": `claude plugin install stripe@anthropic-plugin-directory`, `codex plugin add stripe@openai-curated`, or `stripe agent setup`. Manual: `npx skills add https://docs.stripe.com`, "Manually installed skills don't auto-update. Run `npx skills update -y`". Index at `https://docs.stripe.com/.well-known/skills/index.json`. | bundled in plugin | https://docs.stripe.com/skills.md and https://docs.stripe.com/agents/plugin.md |
| Sentry | Claude Code only: `claude plugin marketplace add getsentry/sentry-mcp` then `claude plugin install sentry-mcp@sentry-mcp`. README names no Codex plugin and no end-user skill. | `claude mcp add sentry -- sentry mcp` | https://github.com/getsentry/sentry-mcp |
| Vercel | `npx plugins add vercel/vercel-plugin` (one command for all supported tools) | n/a | https://github.com/vercel/vercel-plugin |
| Linear | No first-party skill or plugin found. Docs give only `claude mcp add --transport http linear-server https://mcp.linear.app/mcp` and `codex mcp add linear --url https://mcp.linear.app/mcp`. | MCP only | https://linear.app/docs/mcp |

- Pattern: the large vendors ship one git repo that carries one skills folder and one manifest per
  agent (Cloudflare), and add `npx skills add` as the fallback for agents with no plugin system.
  **Opinion**: this is the dominant modern practice.
- Stripe adds a hosted well-known index so `npx skills add https://docs.stripe.com` needs no git.
  https://docs.stripe.com/skills.md
- Stripe also tells users to fetch with plain curl if `npx skills` is missing, from
  `https://docs.stripe.com/.well-known/skills/index.json`. That is a fallback, not the main path.
  https://docs.stripe.com/skills.md
- Plugins are preferred over bare skills because they keep updates and the MCP config together:
  Stripe says its plugin "automatically configure[s] the Stripe MCP server, install[s] our skills,
  and make[s] sure they're up to date". https://docs.stripe.com/skills.md
- Cloudflare's two marketplace files differ in shape (Claude: `source: "./"`; Codex: `source.url`
  plus a `policy` and `category`), so keep both. https://github.com/cloudflare/skills (files
  `.claude-plugin/marketplace.json`, `.agents/plugins/marketplace.json`)

## 8. Self-hosted: pointing users at the right version

- GitLab (self-managed and SaaS) uses one MCP URL pattern with the instance as a placeholder:
  `claude mcp add -s user --transport http GitLab https://<gitlab.example.com>/api/v4/mcp` and
  `codex mcp add GitLab --url "https://<gitlab.example.com>/api/v4/mcp"`. The docs page that holds the
  command is generated per reader. https://docs.gitlab.com/user/gitlab_duo/model_context_protocol/mcp_server
- Sentry: the `seer` skill is off by default when the host is not `sentry.io`. This comes from a
  search snippet of the toolkit README, so treat it as **unverified**. https://github.com/getsentry/toolkit
- Claude Code plugins have `userConfig` for an endpoint, substituted into an MCP server `url` as
  `${user_config.api_endpoint}` (`type: string`, `required: true`). That lets one plugin point at any
  instance. https://code.claude.com/docs/en/plugins/manifest-reference.md
- Unverified: any equivalent URL substitution in a Codex plugin `mcp.json`. The Codex docs read show
  a fixed `url` only.
- A marketplace entry can pin a release channel by ref or sha, and two marketplaces can offer
  `stable` and `latest`. https://code.claude.com/docs/en/plugins/host-marketplace.md
- No source found for a product that tells self-hosted users to match a plugin tag to their server
  version. **Opinion**: the cleanest fix is to serve the skill from the instance, which is what the
  Skills extension and well-known index both do. The skill then cannot drift from the server.

## 9. Comparison of options

| Option | One-step install | Updates | Claude Code | Codex | Other agents | Needs public git repo | Matches instance version |
|---|---|---|---|---|---|---|---|
| Git plugin marketplace (one repo, two manifests) | `claude plugin install x --marketplace org/repo`; `codex plugin marketplace add` then `codex plugin add` (two steps) | Claude: manual or opt-in auto-update, version bump or SHA; Codex: `marketplace upgrade` | Yes | Yes | No (use `npx skills`) | Yes (private repo works for users with git access) | No, one version for all instances |
| `npx skills add owner/repo` | Yes | `skills check` and `skills update`, lockfile | Yes | Yes | 75+ agents | Yes | No |
| `npx skills add https://<instance>` (well-known index) | Yes | Re-run `add`; `update` behavior for well-known is unverified | Yes | Yes | Yes | No | Yes, served by the instance |
| Hosted `marketplace.json` URL with `archive` zip (`sha256`) | `/plugin marketplace add https://<instance>/...` then install | Needs version bump; auto-update off by default | Yes | Not described in docs | No | No | Yes if the instance serves it |
| Skills over MCP (SEP-2640) | None beyond connecting the MCP server | Automatic: server serves the live skill, approval re-asked on change | Yes, beta, with conditions (section 6.2) | Unverified | Few clients | No | Yes, by design |
| MCP server `instructions` | None | Automatic | Yes, 4,096 chars | Yes, first 512 chars weigh most | Most MCP clients | No | Yes |
| APM (`apm install owner/repo`) | Yes | Lockfile, Dependabot or Renovate | Yes | Yes | 10 targets | Yes (git only documented) | No |
| Tarball plus `curl \| tar` into `~/.claude/skills` | Yes | None | Yes | Path differs | Path differs | No | Only by hand |

## 10. Open questions

1. Public git remote. A marketplace repo (for example `denrei/agent-plugins`) is the common path for
   Claude Code and Codex. Is the repo going public, or does Denrei serve everything from instances?
2. Codex and Skills over MCP. Does Codex load `skill://` resources? Test against the Codex CLI;
   the docs read do not say.
3. Does `npx skills add https://<instance>` read `/.well-known/skills/index.json` or only
   `/.well-known/agent-skills/index.json`? Stripe's index is at the former. Test with the CLI source
   before building the endpoint.
4. Does Codex support `${...}` substitution in a plugin `mcp.json` `url`? If not, the plugin should
   not bundle the MCP server for self-hosted use.
5. MCP protocol revision. Skills over MCP uses revision `2026-07-28`. What revision does the Denrei
   MCP server (Laravel Rust) speak, and does its Rust MCP crate support the extension?
6. Is a beta feature acceptable as the instance-version route given Team and Enterprise users have it
   off by default?
7. Skill versioning. The standard has no `version` field; the spec's own example uses
   `metadata.version`. Should Denrei stamp the server version there so an agent can compare it with
   the server it talks to?

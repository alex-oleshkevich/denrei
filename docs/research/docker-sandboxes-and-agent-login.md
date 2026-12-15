# Docker Sandboxes in depth, and logging an agent in without SSH

Researched 2026-12-14 for `denrei-runner`. This extends `docs/research/agent-sandboxes-and-runner-config.md`, which holds the overview of Docker Sandboxes, the Claude devcontainer and the Codex sandbox. This note does not repeat it. Every claim cites a primary source (vendor docs, vendor CLI reference, vendor source code fetched and read today). Anything not confirmed there is marked **unverified**. Opinions are marked **Opinion**.

Shorthand:
- `DK` = https://docs.docker.com/ai/sandboxes
- `DKR` = https://docs.docker.com/reference/cli/sbx
- `CC` = https://code.claude.com/docs/en
- `CX` = https://learn.chatgpt.com/docs (Codex docs; developers.openai.com/codex redirects here with a 308)
- `CCACP` = https://github.com/agentclientprotocol/claude-agent-acp, commit 13000f1 of 2026-12-14, files read in a local clone
- `CXACP` = https://github.com/zed-industries/codex-acp, commit 296069e of 2026-07-22, files read in a local clone
- `ACP` = https://agentclientprotocol.com/protocol

## Part A. Docker Sandboxes (`sbx`)

### A0. Is `docker sandbox` a different product?

- Yes, an older one. The Docker Desktop integration with `docker sandbox` commands is marked "deprecated" and superseded by the standalone `sbx` CLI (https://docs.docker.com/ai/sandboxes/docker-desktop/, search result title "Docker Desktop sandboxes (deprecated)"; the page body itself returned 404 through my fetcher, so the exact wording is **unverified**).
- `sbx` needs neither Docker Desktop nor Docker Engine: "You don't need Docker Desktop or Docker Engine to use `sbx`." (`DK/install/`).
- The `sbx` repository is proprietary, owned by Docker Inc. (https://github.com/docker/sbx-releases, LICENSE file; README lists release channels stable, `-rcN` and nightly).
- `sbx` has a local daemon called `sandboxd` (`sbx daemon`: "Manage sandboxd daemon", `DKR/`). Most commands dispatch to it. The global `--cloud` flag sends them to "the Docker Cloud Sandboxes API instead of local sandboxd" (`DKR/ls/`).

### A1. Platforms, requirements, licensing, login

Source: https://docs.docker.com/ai/sandboxes/install/ and https://docs.docker.com/ai/sandboxes/.

| OS | Requirement quoted |
| --- | --- |
| macOS | "macOS Sonoma version 14 or later" on Apple silicon (Intel Macs are not listed) |
| Windows | "Windows 11", 64-bit Intel or AMD; Windows Hypervisor Platform enabled for local sandboxes |
| Linux | "Ubuntu 24.04 or later", x86-64 or Arm; KVM and the user in the `kvm` group; "Docker doesn't support Ubuntu derivatives like Linux Mint or Pop!_OS" |

- Other Linux: the sbx-releases README offers manual packages for Ubuntu (.deb) and Rocky Linux 8 (.rpm) (https://github.com/docker/sbx-releases).
- Install on Ubuntu without Docker Engine: `curl -fsSL https://get.docker.com | sudo REPO_ONLY=1 sh` then `sudo apt install docker-sbx` (`DK/install/`).
- Licensing: "The `sbx` CLI and local sandbox compute are free, including for commercial work." Cloud compute is pay-as-you-go. Org policy management is a separate paid subscription (`DK/`).
- Login: required. `sbx login` "opens a browser for Docker OAuth". Headless: `echo "$DOCKER_PAT" | sbx login --username <your-docker-id> --password-stdin`, with a PAT of at least Read scope (https://docs.docker.com/ai/sandboxes/workflows/automation/).
- Why: "Signing in gives each sandbox a verified identity" (`DK/faq/`). An org that restricts egress must allow `login.docker.com`, `hub.docker.com`, `registry-1.docker.io` for sbx to authenticate and pull images (`DK/faq/`).
- Gap for denrei: a self-hosted user needs a Docker account just to run sandboxes. **Opinion:** a hard requirement for the SaaS-parity story; keep it an optional driver.

### A2. Lifecycle commands, scripting, JSON

Source: `DKR/` (33 subcommands listed), https://docs.docker.com/ai/sandboxes/usage/, https://docs.docker.com/ai/sandboxes/workflows/automation/.

| Need | Command | Notes |
| --- | --- | --- |
| Create | `sbx create AGENT\|SANDBOX_KIT [PATH...]` | `AGENT` is one of `claude, codex, copilot, cursor, devin, docker-agent, droid, kiro, opencode, shell` (`DKR/create/`) |
| Run | `sbx run [flags] [AGENT\|SANDBOX_KIT] [PATH...] [-- AGENT_ARGS...]` | `-d/--detach`: "Start the sandbox, print its ID, and exit without opening a session". `--rm` cannot combine with `--detach` (`DKR/run/`, `usage/`) |
| Exec | `sbx exec [flags] SANDBOX COMMAND [ARG...]` | see A3 |
| Stop | `sbx stop` | "Stop one or more sandboxes without removing them" |
| Remove | `sbx rm` | asks for confirmation and requires the sandbox stopped unless `--force` (`usage/`). `sbx prune` removes stopped ones |
| List | `sbx ls` | `--json`, `--format table\|json\|yaml`, `-q` names only (`DKR/ls/`) |
| Inspect | `sbx inspect` | "Show details for a sandbox" |

Scriptability, verbatim from the automation page:
- "Confirmations require terminal input. Piping an answer, such as `echo y`, does not confirm an operation." Use `--force`; for `sbx logout` use `--yes`.
- "Use `--format json` or `--format yaml` on commands that support structured output." `--json` is an alias.
- "Results go to stdout. Errors, warnings, hints, and progress go to stderr."
- Global `--no-input`: "Never prompt; fail with the command to run instead" (`DKR/ls/`). The automation page does not mention it (**unverified** whether it covers every command).
- Without a terminal, create and run "fail if a workspace directory does not exist", so create it first.
- Exit codes: `sbx exec` returns the command's exit status; 125 when it cannot run the command, 127 for a missing executable in a local sandbox (`DKR/exec/`).
- Naming: `--name` sets the sandbox name; the default is `<agent>-<workdir>` (`DKR/create/`). **Opinion:** the runner should always pass `--name denrei-<session_id>`.

### A3. Piping a command's stdin and stdout (the ACP transport)

Source: https://docs.docker.com/reference/cli/sbx/exec/. Exact flags:

```
sbx exec [flags] SANDBOX COMMAND [ARG...]
-e, --env          Set environment variables
    --env-file     Read in a file of environment variables
-i, --interactive  Keep STDIN open even if not attached
    --no-progress  Suppress progress output
-t, --tty          Allocate a pseudo-TTY
-u, --user         Username or UID (format: <name|uid>[:<group|gid>])
-w, --workdir      Working directory inside the container
```

- So `sbx exec -i -w <dir> -e KEY=VALUE SANDBOX claude-agent-acp` is the closest analogue of `docker exec -i`, with no `-t`. The flags are the documented ones.
- Foreground only: "Detached execution (`-d` or `--detach`) isn't supported" (`usage/`). The exec page says sessions cannot detach.
- `--no-progress` matters: progress and "automatic start messages" would otherwise appear. They go to stderr per the automation page, but pass the flag anyway. With `--cloud`, `--user` and `--no-progress` are not supported (`DKR/exec/`).
- Automation example: `sbx exec ci-task -- claude --dangerously-skip-permissions -p "Review the code and commit your changes"` (automation page). It uses `--` before the command.
- **Unverified:** that stdin and stdout are binary-safe and unbuffered for long-lived JSON-RPC, that closing the host's stdin reaches the process, and what happens to the child when `sbx` is killed. The pages say only "Keep STDIN open". I found no mention of framing or buffering. The runner needs a spike: pipe 1 MiB of newline-delimited JSON both ways, then kill `sbx` and look for the child.
- Risk: the sandbox must be running first; `sbx exec` on a stopped sandbox behavior is **unverified** (the `sbx attach` description says it starts a stopped cloud sandbox, "Attach to a cloud sandbox, starting it first if it is stopped", `DKR/`).

### A4. Images, templates, kits, agent versions

- `sbx create -t, --template`: "Container image (default: agent-specific image)" (`DKR/create/`). `--pull always|missing|never` sets the pull policy.
- Shipped images: `docker/sandbox-templates:claude-code` and `docker/sandbox-templates:codex` (https://docs.docker.com/ai/sandboxes/agents/claude-code/, https://docs.docker.com/ai/sandboxes/agents/codex/).
- Default commands: `claude --dangerously-skip-permissions` and `codex --dangerously-bypass-approvals-and-sandbox`. "Everything after `--` is passed directly to Claude Code" (claude-code page, codex page).
- Version pinning of the agent inside the shipped images is not documented (claude-code page: "doesn't cover version pinning"; **unverified**).
- Save a stopped sandbox as a template: `sbx template save my-sandbox my-template:v1`, then `sbx run -t my-template:v1 claude`. Also `sbx template ls`, `rm`, `save --output` (tar), `load`. "A saved template isn't a backup of the whole sandbox." Mounted filesystems are excluded (`usage/`).
- Kits (experimental): a kit is a container image with a YAML descriptor starting `# syntax=docker/sandbox-kit:3`. A "workload" kit "controls the base environment, agent installation, and launch command". "A kit is referenced by its image tag, such as `docker.io/sbx/claude:2.1.267`, so the tag is the version pin." The descriptor can use an existing agent image (https://docs.docker.com/ai/sandboxes/customize/ and https://docs.docker.com/ai/sandboxes/customize/author/). Spec: https://github.com/docker/sandbox-kit-spec/blob/main/docs/spec/SPEC-v3.md (not read; **unverified** in detail).
- Kit install sources default to Docker Hub only ("an allowlist of sources that defaults to Docker Hub only", https://docs.docker.com/ai/sandboxes/security/). Whether a private or GHCR image is allowed is **unverified**.
- What this means for switching images from the Denrei UI: the runner would hold a list `{name, image ref or kit tag}`, and each new session runs `sbx create --name denrei-<id> -t <ref> ...`. Switching "version A to version B to codex" is a different `-t` per session, with no host change. Whether `-t` accepts an arbitrary registry image on a local sandbox is not stated outright (the `--template` text says "Container image"; the cloud text says it "must already exist"). **Unverified** for local custom images.

### A5. Credentials and subscription logins

Source: https://docs.docker.com/ai/sandboxes/configuration/credentials/, https://docs.docker.com/ai/sandboxes/security/.

- Built-in services: `anthropic, cursor, droid, github, google, groq, mistral, nebius, openai, openrouter, xai`. Each maps to env vars and API domains.
- Set with `sbx secret set anthropic` (prompt), `--ref 'op://...'` (1Password or AWS), `--command 'gh auth token'`, or `sbx secret import`. Also `sbx secret set-custom` (experimental).
- Scope: "Service secrets are global by default"; `--sandbox <name>` scopes one to a sandbox, and it wins over global.
- Injection: the host proxy "checks outbound requests against declared services, then writes the credential into the auth header. The sandbox never sees the real value." The sandbox env holds a placeholder such as `proxy-managed`. Injection requires HTTPS for external endpoints.
- OAuth: the page says "A host-side sign-in flow; the token never enters the sandbox." Codex: `sbx secret set openai --oauth`, which "opens a browser window for authentication and stores the resulting tokens in your OS keychain" (codex page). Claude Code: with no API key, run `/login` inside the sandbox (claude-code page: "use the `/login` command inside Claude Code to authenticate via OAuth").
- Contradiction to resolve: the credentials page says the Claude OAuth token never enters the sandbox, while the claude-code page only tells you to run `/login` inside the sandbox. The earlier note said the `/login` token is stored in the sandbox. Where the Claude `/login` token ends up is **unverified**.
- Plans: the credentials page does not name Claude Pro, Max or ChatGPT plans, so subscription support by plan is **unverified**. The Codex `--oauth` flow is a browser sign-in; whether it gives ChatGPT-plan tokens or an API key is **unverified**.
- Storage: macOS Keychain; Windows Credential Manager or a file under `%APPDATA%\com.docker.sandboxes`; Linux Secret Service, else a file under `~/.config/com.docker.sandboxes` (file mode only). "Any user or process that can read the file can retrieve the stored credentials." (credentials page; the FAQ confirms the file fallback on headless Linux.)
- Approvals per domain are stored in `~/.config/sbx/credentials.yaml`, and the file holds approvals, not secrets (credentials page).
- Headless: `sbx secret import --all` (`--force`, `-t`) preconfigures global secrets in CI (automation page).
- Note for the "Denrei token never enters the sandbox" rule: Docker's model is the same shape, with the host proxy as the only holder. But the secrets live in Docker's store, not in the runner.

### A6. Network policy

Source: https://docs.docker.com/reference/cli/sbx/policy/allow/network/, https://docs.docker.com/ai/governance/local/network-rules/, https://docs.docker.com/ai/sandboxes/security/defaults/.

- Default: "All outbound TCP traffic, including HTTP, HTTPS, and SSH, is blocked unless an explicit rule allows the destination." UDP off, ICMP blocked, DNS via an internal resolver that enforces policy.
- CLI: `sbx policy allow network [--sandbox SANDBOX] RESOURCES [flags]`. Also `deny`, `ls`, `rm`, `inspect`, `log`, `check`, `init`, `refresh`, `reset`, `approval` (`DKR/policy/`).
- `RESOURCES` is a comma-separated list of hostnames, domains, IPs or CIDRs. Patterns: `example.com`, `*.example.com`, `**.example.com`, `api?.example.com`, `api[12].example.com`, `example.com:443`, `[2001:db8::1]:443`, and `**` for all. A bare `*` is rejected.
- HTTP-level filters: `--method GET,HEAD`, `--path '/v1/**'` (default `/**`), `--query name=value`, `--protocol tcp|udp`.
- Per sandbox: `--sandbox NAME` on allow; `--deny-network` on `create` and `run` ("Add a per-sandbox network deny rule"). Without `--sandbox`, a rule is global to all sandboxes. "Removing a sandbox also removes the rules scoped to it." A sandbox deny rule overrides a kit's allow rule (network-rules page).
- Live change: "Allow and deny changes apply right away. ... Changes take effect immediately." (network-rules page). `sbx policy reset` restarts the daemon and stops running sandboxes.
- Conflict rule: locally, a rule is refused if the same scope holds the opposite decision for the same resource; remove it first.
- Defaults include broad wildcards (security page); "Run `sbx policy ls` to see the full list ... and remove entries you don't need."
- Org rules take precedence over local rules (defaults page).
- Gap: the allowlist lives in the Docker daemon's policy store, not in the runner. The plan says a proxy in the runner enforces the allowlist. With `sbx` that proxy is Docker's. The runner could translate its list into `sbx policy allow network --sandbox <name> ...` calls, but then enforcement is Docker's, and the host-side proxy cannot be swapped for the runner's. All outbound TCP is forced through Docker's proxy, with an upstream proxy only for HTTP and HTTPS (https://docs.docker.com/ai/sandboxes/architecture/). Chaining Docker's proxy to a runner proxy is **unverified**; the "Upstream proxy" setting exists (https://docs.docker.com/ai/sandboxes/configuration/) but its page was not read.

### A7. Workspace, mounts, volumes, ownership

- Workspace: shared "through a filesystem passthrough", "instant with no sync process involved". By default the path is the same absolute path as the host. Virtiofs caching can be turned off with `DOCKER_SANDBOXES_ENABLE_VIRTIOFS_CACHE=0` (https://docs.docker.com/ai/sandboxes/architecture/).
- Extra mounts: `sbx create claude . /path/to/docs:ro` (positional extra paths, optional `:ro`) and `--mount HOST:SANDBOX_PATH` "to a kit `host-mount@1` path" (`DKR/create/`).
- `--clone`: run on "a private in-container clone of the host Git repo" (`DKR/run/`).
- Persistence: "Everything in a sandbox persists until you remove it." Mountless workspace files, packages and config survive stop and restart (`usage/`).
- Named volumes: `-v, --volume NAME:MOUNTPATH` is "cloud only, experimental" (`DKR/create/`). `sbx volume create` and `inspect` are cloud only; `ls` and `rm` are local (`DKR/volume/`). For local sandboxes, "Block volumes declared by v3 kits with `volume@1` also survive local sandbox removal" (`usage/`). `volume@1` syntax lives in the kit spec, not read (**unverified**).
- So the "one agent-home volume per (agent, project)" plan has no CLI flag locally. Options: a v3 kit declaring `volume@1` (**unverified** that it can be named per project), or keeping the sandbox itself per (agent, project) so it persists, which breaks "one sandbox per session". Docker's own docs say sandboxes "don't pick up user-level configuration from your host, such as `~/.claude`" (claude-code page), and `--mount` to a kit path is the only documented local bind mount for non-workspace data.
- File ownership and UID mapping: not documented in the pages read (**unverified**). The only ownership text is a WSL Git `safe.directory` note (https://docs.docker.com/ai/sandboxes/troubleshooting/).
- Each sandbox runs its own Docker daemon and image cache, with no layer sharing across sandboxes (architecture page). **Opinion:** cold-start and disk cost per session; measure.
- Docker's warning: the agent has direct write access to the mounted workspace; review git hooks, CI config and scripts (security page, covered in the earlier note).

### A8. MCP

Source: https://docs.docker.com/ai/sandboxes/mcp-gateway/, https://docs.docker.com/ai/sandboxes/workflows/development/, https://docs.docker.com/ai/sandboxes/troubleshooting/.

- Each sandbox gets one gateway endpoint: the gateway "gives the agent inside the sandbox one MCP endpoint." Remote servers are connected to by the gateway; local stdio servers run on the host and the agent reaches them only through the gateway.
- Registration commands: `sbx mcp add`, `ls`, `inspect`, `rm`, `load` (attach to a running sandbox), `unload`, `auth`. `--static-mcp` on `run`/`create` pre-loads a fixed set at creation (`DKR/create/`).
- `sbx mcp add --url` registers a remote server; if the hostname resolves to private, loopback or link-local addresses, `sbx` "registers the server but warns you", and `--skip-ssrf-check` suppresses it (MCP page). So a host-served HTTP MCP on `127.0.0.1` can be registered by URL, and the gateway, running on the host, would call it. Whether the gateway forwards per-session auth headers and streamable HTTP correctly for a runner-side endpoint is **unverified**.
- Direct reach from the sandbox: "Services running on your host are reachable from inside a sandbox using the hostname `host.docker.internal`. ... The sandbox proxy translates that hostname to `localhost`, so you must add the `localhost` address with the specific port to your network policy allowlist", for example `sbx policy allow network localhost:11434` (development workflow page).
- Troubleshooting says a connection-refused on `127.0.0.1` or a LAN IP means "the address is not reachable from within the sandbox VM" (troubleshooting page). So the address is `host.docker.internal:<port>`, and the policy rule is `localhost:<port>`.
- Rule granularity: the allow is global unless `--sandbox` is given. Per-session port plus per-sandbox rule is possible: `sbx policy allow network --sandbox denrei-<id> localhost:<port>`.
- Unix sockets: not mentioned anywhere in the pages read (**unverified**). Treat as unsupported.
- Risk: any process in the sandbox can call that port, so the per-session secret in the earlier note still applies.

### A9. API and SDK

Source: https://docs.docker.com/ai/sandboxes-api/.

- A TypeScript SDK and a REST API: "create cloud sandboxes, run commands, and transfer files". The page names the cloud only, requires "an active Docker Agentic Platform subscription for cloud access", and does not list endpoints, transport or an exec stream. An OpenAPI spec is linked.
- Local: `sandboxd` is the local daemon (`DKR/ls/`). Its socket or API is **unverified** and undocumented in the pages read. No Go or Rust library found.
- **Opinion:** for a local runner, the CLI is the only documented surface. The cloud API costs money and puts the project in Docker's cloud, so it does not fit.

### A10. Integration points and risks for `denrei-runner`

Concrete hooks (all from the sections above):

| Step | Call | Source |
| --- | --- | --- |
| Detect | `sbx version`, `sbx diagnose` | `DKR/` |
| Check login | `sbx login` state; **unverified** command to test it non-interactively. `sbx ls --json` may fail when logged out | automation page |
| Create | `sbx create --name denrei-<id> -t <image> [--cpus N] [-m 4g] [-e K=V] [--deny-network ...] shell <project>` | `DKR/create/` |
| Start | `sbx run -d --name denrei-<id> ...` | `DKR/run/` |
| Network | `sbx policy allow network --sandbox denrei-<id> <hosts>` and `localhost:<mcp-port>` | policy page |
| Spawn agent | `sbx exec -i --no-progress -w <dir> -e K=V denrei-<id> claude-agent-acp` | `DKR/exec/` |
| Status | `sbx ls --json`, `sbx inspect` | `DKR/ls/` |
| Stop, clean | `sbx stop`, `sbx rm --force denrei-<id>` | `usage/` |
| Credentials | `sbx secret set anthropic`, `sbx secret set openai --oauth`, `sbx secret import` | credentials page |

Gaps and risks:
1. Docker login required for every user (A1).
2. Exec stream fidelity for JSON-RPC is unverified (A3).
3. No local named volume flag; per-(agent, project) volume needs a kit or a long-lived sandbox (A7).
4. The allowlist is enforced by Docker's proxy; the runner cannot replace it (A6).
5. Local custom images and agent version pinning are unclear; kits are experimental (A4).
6. The Claude OAuth token location conflicts between two Docker pages (A5).
7. Ubuntu 24.04 or later only on Linux, Apple silicon only on macOS, so older Linux and Intel Macs are out (A1).
8. `sbx` is experimental in parts (kits, `env`, `skills`, volumes) and its CLI has changed (the troubleshooting page shows a v0.42 to v0.43 shorthand break), so pin and test the version.
9. Every `sbx exec` goes through the Docker daemon. If the daemon dies, so do the sessions (inferred, **unverified**).
10. All orchestration commands need parsing of text or JSON from a proprietary binary. Treat as a `SandboxDriver` implementation only.

## Part B. Logging the agent in remotely (no SSH)

### B1. Claude Code login flows

Source: https://code.claude.com/docs/en/authentication, https://code.claude.com/docs/en/cli-reference.

- `/login` in a session, or `claude auth login` in a shell. Flags: `--email`, `--sso`, `--console` ("sign in with Anthropic Console for API usage billing instead of a Claude subscription"), plus `--claudeai` used by the adapter (CLI reference; the `--claudeai` flag appears in `CCACP/src/auth-methods.ts`).
- Headless fit: "If the browser doesn't open automatically, press `c` to copy the login URL ... If your browser shows a login code instead of redirecting back after you sign in, paste it into the terminal at the `Paste code here if prompted` prompt." (authentication page). So the flow is: print URL, user signs in, user pastes a code on stdin. No device code.
- `claude auth login` accepts the pasted code "since Claude Code 2.1.126" when the localhost callback cannot be reached (comment in `CCACP/src/auth-methods.ts`; Claude Code changelog not read, so the version number rests on that comment).
- Whether `claude auth login` works with no TTY (piped stdin and stdout) is **unverified**. The adapter runs it through a client-provided terminal (B3).
- `claude setup-token`: "Generate a long-lived OAuth token for CI and scripts. Prints the token to the terminal without saving it. Requires a Claude subscription." It "opens the same browser authorization flow as `/login`" and the token "authenticates with your Claude subscription and requires a Pro, Max, Ultra, Team, or Enterprise plan". It is "a one-year OAuth token". It "can't establish Remote Control sessions or fetch claude.ai connectors" (authentication page).
- That token is read from `CLAUDE_CODE_OAUTH_TOKEN`; precedence puts it fifth, below `ANTHROPIC_API_KEY` and above stored `/login` credentials. Bare mode ignores it (authentication page).
- Status: `claude auth status` prints JSON with `authMethod` in `none, claude.ai, oauth_token, api_key, api_key_helper, third_party`, exits 0 if logged in and 1 if not. From v2.1.318 it has `loginExpiresAt`. `--text` gives a human line (CLI reference, authentication page).
- Storage: Linux `~/.claude/.credentials.json` mode 0600. macOS Keychain, with the same file as fallback. Windows `%USERPROFILE%\.claude\.credentials.json`. With `CLAUDE_CONFIG_DIR` set the file lives under that directory and the Keychain entry is keyed to it (authentication page). Account details also live in `~/.claude.json`, per the earlier note and `CC/devcontainer`.
- Lifetime of the `/login` credential: it has "two end dates", an earlier one by which to sign in again and a later hard one. "Using Claude Code doesn't extend the login." After expiry requests fail with `Login expired` (authentication page, "Check when a stored login ends"). The access token lifetime and refresh interval are not given (**unverified**).
- A claude.ai login needs `claude.ai` and `platform.claude.com` reachable (`CC/sandbox-environments`, per the earlier note).

### B2. Codex login flows

Source: https://learn.chatgpt.com/docs/auth, https://learn.chatgpt.com/docs/auth/ci-cd-auth, and `codex-rs/login/src/device_code_auth.rs` in https://github.com/openai/codex (read in a local clone).

- Methods: ChatGPT sign-in (`codex login`), API key (`printenv OPENAI_API_KEY | codex login --with-api-key`), and a Codex access token for Enterprise automation (`codex login --with-access-token`) (auth page).
- Headless: "Preferred: Device code sign-in (beta). Enable it in your ChatGPT settings or workspace permissions, then run `codex login --device-auth`." Fallbacks: copy `~/.codex/auth.json` from a machine with a browser, or forward callback port 1455 over SSH (auth page).
- Device flow in source: it posts to `{auth_base_url}/deviceauth/usercode`, prints "1. Open this link in your browser and sign in to your account", the URL `{base_url}/codex/device`, then "2. Enter this one-time code (expires in 15 minutes)", and polls the token endpoint, giving up with "device auth timed out after 15 minutes" (`device_code_auth.rs`). So the person visits a URL and types a code in the browser; nothing is pasted back to the CLI. The CLI polls.
- The prompt goes to stdout with ANSI color codes, so a relay must strip them or call the same endpoints itself. No TTY is needed by `println!` (**Opinion**, from the source; not tested).
- Storage: `auth.json` under `CODEX_HOME` (default `~/.codex`), with `cli_auth_credentials_store` set to `file`, `keyring`, `auto` or `ephemeral` (auth page). In a container `file` is the only workable mode.
- Lifetime: "Codex refreshes tokens automatically before they expire". If `last_refresh` is older than about 8 days, Codex refreshes before the run continues, and it writes the new tokens back to `auth.json`. "Treat `~/.codex/auth.json` like a password". Use "one `auth.json` per runner or serialized workflow. Don't share it across concurrent jobs or machines" (CI/CD auth page). This matters: concurrent sessions that share one agent-home volume can race on refresh.
- The same page says "The right way to authenticate automation is with an API key" and that `auth.json` is for when you must run as your Codex account.
- Device-code login being beta and gated by a ChatGPT setting means it can fail for accounts that lack the setting (auth page).

### B3. ACP: `authMethods` and `authenticate`

Source: https://agentclientprotocol.com/protocol/authentication, https://agentclientprotocol.com/protocol/initialization.

- `initialize` returns `authMethods`. Method types: `agent` (default; the agent logs in itself, the client calls `authenticate {methodId}` and the agent returns `{}`), and `terminal` (the client runs the agent program interactively with the given `args` and `env`, then "reconnects and reinitializes the Agent after a successful exit"). The client MUST NOT call `authenticate` for a terminal method. The client advertises `clientCapabilities.auth.terminal: true` to receive terminal methods (authentication page).
- Errors: `-32000` "Authentication required" on `session/new`. Optional `auth/status` (states `authenticated`, `unauthenticated`, `not_required`, `unknown`, with accounts) and `auth/status_update`, and `logout` (authentication page). The page defines no `env_var` type; `codex-acp` uses one anyway (below), from a newer SDK.

`claude-agent-acp` (`CCACP/src/auth-methods.ts`, `src/v1/acp-agent.ts`):
- Terminal methods are offered only when the client sets `clientCapabilities.auth.terminal === true`, or `_meta["terminal-auth"] === true` (then each method also carries `_meta["terminal-auth"] = {command, args, label}`).
- Ids: `claude-ai-login` ("Claude Subscription", args `--cli auth login --claudeai`), `console-login` ("Anthropic Console", args `--cli auth login --console`), and on a remote machine `claude-login` ("Log in with Claude", args `--cli`, which runs `claude /login`). Remote means any of `NO_BROWSER`, `SSH_CONNECTION`, `SSH_CLIENT`, `SSH_TTY`, `CLAUDE_CODE_REMOTE` is set. The source comment says "clients such as Tidewave set `NO_BROWSER` to get it".
- `authenticate` in v1 only handles the legacy gateway methods (`gateway`, `gateway-bedrock`), offered only if the client advertises `auth._meta.gateway`. It does not run an OAuth login. So the client has to run the terminal login itself. v2 `auth/login` likewise says "terminal logins are the client's to run" (`src/v2/auth.ts`).
- The `--cli` argument makes the adapter binary run the bundled Claude CLI (`src/index.ts`: `if (process.argv.includes("--cli"))`).
- `--hide-claude-auth`: the adapter can be started with this flag, and then "this integration must never bill a claude.ai subscription, except a Claude Enterprise plan". It hides the claude.ai login and refuses sessions with `authRequired`, reason `claude_subscription_not_supported`: "This integration does not support using claude.ai subscriptions." (`src/hide-claude-auth.ts`). Not on by default. Whoever embeds the adapter chooses it.
- The adapter reports login state with `auth/status` and `_auth/status_update`, and it detects a login done elsewhere at the start of each prompt (`docs/air-extensions.md`, `src/auth-status.ts`).

`codex-acp` (`CXACP/src/codex_agent.rs`):
- `initialize` returns three methods of type agent or env var: `chatgpt` ("Login with ChatGPT", "requires a paid ChatGPT subscription"), `codex-api-key` and `openai-api-key` (env var methods). If `NO_BROWSER` is set, `chatgpt` is removed, with the comment "Until codex device code auth works, we can't use this in remote ssh projects".
- `authenticate("chatgpt")` starts `codex_login::run_login_server` (the localhost callback browser flow) and waits in `block_until_done`. It does not use device code, and the response carries no URL. Where the URL goes is **unverified**; the library probably tries to open a browser. In a sandbox that fails.
- `authenticate("codex-api-key")` and `("openai-api-key")` read the key from the adapter's own environment (`CODEX_API_KEY` or `OPENAI_API_KEY`) and write it to `auth.json` through `login_with_api_key`. So the runner can pass the key as `-e` and call `authenticate`.
- The README of codex-acp was not fetched; no docs beyond source.

Answer: through ACP alone, the runner can drive only the API-key logins for Codex (set env, call `authenticate`) and the terminal logins for Claude (spawn the command, which is not ACP traffic). Neither adapter returns a URL or code over ACP for a remote relay. The runner must run `claude auth login` (or `codex login --device-auth`) itself in the sandbox, as a separate process, and read its output.

### B4. Terms

- Anthropic, Claude Code legal page (https://code.claude.com/docs/en/legal-and-compliance): "OAuth authentication is intended exclusively for purchasers of Claude Free, Pro, Max, Ultra, Team, and Enterprise subscription plans and is designed to support ordinary use of Claude Code and other native Anthropic applications." And: "Anthropic does not permit third-party developers to offer Claude.ai login into their own applications, or to route requests through Free, Pro, Max, or Ultra plan credentials on behalf of their users. Moreover, developers may not collect, store, or intermediate Claude.ai credentials or session tokens, sign-in to a Claude account must complete through Anthropic's own flow."
- Same page: "Nor does it prevent an end user from signing in to the unmodified Claude Code binary with their own Claude subscription, including where a platform hosts Claude Code as described under *Can customers offer Claude Code in their products?*". Hosting conditions: the binary "must not be modified", "customers may not remove, disable, or restrict any authentication method built into it", and "Customers may not pay for, resell, or intermediate Claude usage on their end users' behalf. Each end user must authenticate with their own Anthropic API key, Claude subscription plan credentials, or 3P inference provider credential."
- Also: "Advertised usage limits for Pro, Max, and Ultra plans assume ordinary, individual usage of Claude Code and the Agent SDK."
- Reading for Denrei (**Opinion**, not legal advice): a person logging their own unmodified Claude Code in via their own browser is the permitted case; Denrei must not store, proxy or see the claude.ai token or session. A relay that passes the OAuth code through the Denrei server is the risky part, because "developers may not collect, store, or intermediate Claude.ai credentials". Whether a pass-through counts as "intermediate" is for Anthropic to say (contact sales per the page). Running Claude via the Agent SDK is on the API-key side of the rule. `claude-agent-acp` uses the SDK, and its own `--hide-claude-auth` flag exists because some embedders must not bill subscriptions (`CCACP/src/hide-claude-auth.ts`). Whether `claude-agent-acp` counts as "unmodified Claude Code" for the hosting clause is **unverified**.
- OpenAI Terms of Use (updated January 16, 2026): "You may not share your account credentials or make your account available to anyone else", and it bars "Automatically or programmatically extracting data or Output" and "circumventing any rate limits or restrictions" (https://openai.com/policies/terms-of-use/, via a summarizing fetch, so the exact wording is **unverified** against the live page). I found no Codex-specific clause on remote or automated use of a ChatGPT login. Codex docs recommend an API key for automation and treat `auth.json` as a password (CI/CD auth page).

### B5. Simplest relay design

Goal: the person logs in from the Denrei web UI. The credential must land on the agent-home volume.

1. UI: the person clicks "Sign in" on an agent. The server sends a `login.start {agent, method}` message to the runner. (This is a runner protocol change, which needs the user's approval before building.)
2. Runner: starts a short-lived sandbox with the agent-home volume mounted and no project mount, with network limited to the login hosts (Claude: `claude.ai`, `platform.claude.com`; Codex: `auth.openai.com` and `chatgpt.com`, hosts **unverified**). It runs, with no TTY or with a runner-owned pty:
   - Codex: `codex login --device-auth`. Parse the URL and the code from stdout, strip ANSI.
   - Claude: `claude auth login --claudeai`. Parse the printed URL. This flow needs a pasted code at the end (B1). Needs a pty (**unverified** otherwise).
3. Runner to server: `login.url {url, code?, expires_at}`. The server shows it to the person in the UI.
4. Person: opens the URL on their own device and signs in.
   - Codex device flow: enters the 15-minute code in the browser; the CLI polls and succeeds. Nothing returns to Denrei.
   - Claude: the browser shows a code. The person pastes it into a field in the Denrei UI. The server forwards `login.code {code}` to the runner, which writes it to the process's stdin.
5. Runner: waits for exit 0, runs `claude auth status` or `codex login status` (Codex command **unverified**) in the sandbox, reports `login.done {account label}` and stops the sandbox. The credential file stays on the volume (`.credentials.json` or `auth.json`).

What passes through Denrei and for how long:
- Codex device flow: only a URL and a one-time code, expiring in 15 minutes, useless to Denrei without the person's signed-in browser. The token itself never leaves the sandbox. This is the best fit and carries no terms problem on the Anthropic side.
- Claude paste flow: the pasted OAuth authorization code transits the Denrei server for a moment (seconds). It is a one-time authorization code, not a token, but Anthropic's rule on "collect, store, or intermediate Claude.ai credentials" makes this the point to clear with Anthropic. The server must not log or persist it, must hold it in memory, and must drop it once delivered. A safer variant: the UI never sends the code to the server; the runner's own local web page takes it. That needs the person on the runner host's network, which defeats "no SSH". **Opinion:** if Anthropic does not clear the relay, offer only `setup-token`-free options for Claude: API key or Console login (billing through the API), and say so in the UI.
- API key entry (both vendors): the person types the key into the UI; it transits the server in the same way. Better: store it only in the runner's OS keychain, written by a one-shot message that the server does not retain, then inject it into the sandbox as an env var per session (the earlier note, ranking 2).

Why a simple relay beats ACP for login: neither adapter returns a URL over ACP (B3), and `terminal` methods are by design a client-run process. Using the adapter's `terminal-auth` metadata still gives the runner the right command: `claude-agent-acp --cli auth login --claudeai` (from `CCACP/src/auth-methods.ts`), so the runner can build the command from `initialize` and does not hard-code it. Hard-coding is simpler. **Opinion:** hard-code per agent kind, test on upgrade.

## Lessons for Denrei

1. Treat Docker Sandboxes as an optional second driver, not the default. It requires a Docker account (`sbx login`), Ubuntu 24.04 or later, macOS 14 on Apple silicon or Windows 11 with a hypervisor (A1).
2. Spike `sbx exec -i --no-progress` for ACP before committing. The docs promise only an open stdin, with no statement on binary safety, buffering or child cleanup (A3).
3. Do not plan on a local named volume per (agent, project) with `sbx`. `--volume` is cloud only; local needs a v3 kit with `volume@1`, which is experimental and unread (A7).
4. The runner's own egress proxy and allowlist cannot be the enforcer under `sbx`: Docker's proxy is. Map the runner's allowlist to `sbx policy allow network --sandbox <name>` and rely on live changes ("take effect immediately") (A6).
5. For MCP under `sbx`, the documented path is `host.docker.internal:<port>` with an allow rule `localhost:<port>` per sandbox, or Docker's gateway with `sbx mcp add --url`. There is no Unix socket route (A8).
6. Docker's local surface is the CLI only; the SDK and REST API are for cloud sandboxes (A9). Keep the driver interface narrow: create, start, exec-with-pipes, stop, rm, policy.
7. Run agent logins as a separate short-lived process in a login sandbox, not through ACP. Neither `claude-agent-acp` nor `codex-acp` hands a login URL to the client; Claude's methods are `terminal` type that the client must run, and Codex's `chatgpt` method starts a localhost callback server (B3).
8. Prefer Codex `codex login --device-auth` for the first relay build. It needs only a URL plus a 15-minute code and no paste back, so no token passes through Denrei (B2, B5).
9. Claude's browser login needs a pasted code on stdin and a pty is likely needed (B1). Pausing for Anthropic's answer on the relay is wise, because their terms bar developers from collecting, storing or intermediating Claude.ai credentials (B4).
10. Offer API-key or Console login as the Claude path that is clearly allowed. `--hide-claude-auth` in the adapter shows that embedders are expected to meet the same rule (B3, B4).
11. Never share one agent-home volume across concurrent sessions that refresh tokens. Codex says one `auth.json` per runner or serialized workflow, and refreshes every 8 days (B2). Serialize per volume or give each session a copy.
12. Surface expiry in the UI. Claude shows two end dates in `claude auth status` (v2.1.318 or later) and a `setup-token` lasts one year; Codex refreshes silently but fails when the refresh token is revoked (B1, B2).

## Open questions

- Is `sbx exec -i` binary-safe and unbuffered for long JSON-RPC streams, and does killing `sbx` kill the child?
- Can `sbx create -t` use a custom local image from a non-Docker-Hub registry, and how do you pin the agent version inside `docker/sandbox-templates:claude-code`?
- Can a v3 kit declare `volume@1` with a per-project name on local sandboxes?
- Where does the Claude OAuth token live after `/login` inside an `sbx` sandbox: in the sandbox or only on the host (the two Docker pages disagree)?
- Does `sbx secret set openai --oauth` use ChatGPT plan tokens or create an API key? Does a Claude subscription work through the proxy?
- Does `claude auth login` run without a pty, with a code piped to stdin, in a container? What is the OAuth access-token lifetime?
- Does Anthropic consider a Denrei pass-through of the pasted code "intermediating" credentials? Does a runner that hosts `claude-agent-acp` count as hosting the "unmodified Claude Code binary"?
- Which hosts must a login sandbox reach for Codex device auth? What is the command that reports Codex login state?
- Can Docker's proxy chain to a runner-owned proxy through the "Upstream proxy" setting?

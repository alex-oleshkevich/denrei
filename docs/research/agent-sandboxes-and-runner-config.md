# Sandboxing coding agents and configuring a runner remotely

Researched 2026-12-14 for `denrei-runner`. Decisions already made: agents run inside a sandbox (so Claude `bypassPermissions` is acceptable), the runner's Denrei credential never enters the sandbox, the agent reaches Denrei only through MCP the runner provides, and the runner is configured from the web UI with live updates. Sources are vendor docs and repo files fetched 2026-12-14. Anything not confirmed in a primary source is marked **unverified**. Opinions are marked **Opinion**.

Shorthand: `CC` = https://code.claude.com/docs/en, `DK` = https://docs.docker.com/ai/sandboxes, `CX` = https://learn.chatgpt.com/docs (Codex docs; developers.openai.com/codex redirects here), `SRT` = https://github.com/anthropics/sandbox-runtime, `CCR` = https://github.com/anthropics/claude-code/blob/main/.devcontainer.

## 1. Patterns that recur

Sandboxing:
- **The boundary is a container or VM; the per-command OS sandbox is not one.** Claude says Bash sandboxing "isn't a security boundary" and tells you to use a container or VM (`CC/sandboxing`). Codex says the same: if the container is the boundary, run it with `--sandbox danger-full-access` (`CX/agent-approvals-security.md`).
- **Permissive agent mode is paired with a sandbox, and Anthropic and OpenAI both refuse root.** Claude CLI rejects `--dangerously-skip-permissions` as root, so the container user must be non-root (`CC/devcontainer`, `CC/sandbox-environments`). Docker's sandbox runs `claude --dangerously-skip-permissions` by default (`DK/agents/claude-code`).
- **Network is the second half of the boundary.** Anthropic: "File restrictions without network restrictions allow exfiltration. Network restrictions without file restrictions allow reading secrets" (`SRT` README). Every vendor defaults to closed or allowlist: Codex off, SRT empty allowlist, Docker deny-by-default, Claude's reference container default-DROP iptables.
- **Credentials are kept out of the sandbox by a host-side proxy that injects them.** Docker Sandboxes (proxy injects auth headers; the VM sees a sentinel), Claude cloud sessions (separate proxy holds the GitHub token), Codex cloud (secrets removed before the agent phase), microsandbox (claims secrets "never enter the VM", mechanism **unverified**).
- **Anything with a login inside the sandbox is stealable by the agent.** Claude: a malicious project can exfiltrate "the Claude Code credentials stored in `~/.claude`" (`CC/devcontainer`). Codex says the same of Codex credentials (`CX/agent-approvals-security.md`).
- **Local stdio MCP servers run on the host, outside the sandbox.** Docker routes MCP through one host-side gateway and keeps stdio servers on the host (`DK/architecture`, `DK/security`). Claude's Bash sandbox does not cover MCP servers or hooks (`CC/sandbox-reference`).
- **Persistent state goes on a named volume, not the image.** Claude reference container: volumes for `~/.claude` and shell history (`CCR/devcontainer.json`). Docker: sandbox persists until `sbx rm`.
- **Project declares its toolchain image; the agent tool is layered on.** Dev containers `image`/`build` plus a Claude Code Feature (`CC/devcontainer`); Docker agent templates; Codex cloud `universal` image plus setup script.

Remote configuration:
- **Identity and routing facts live on the server; host-safety facts live on the host.** GitLab tags, run-untagged, protected, locked, paused, max timeout are server-side; `concurrent`, executors, `custom_build_dir` are local. Buildkite `no-command-eval`, `no-local-hooks`, `allowed-plugins` are agent-local. Tailscale routes need admin approval and a local `--accept-routes`.
- **The server can narrow, the host owner can narrow further, and neither can widen the other.** GitLab's effective timeout is the shorter of runner and project. Codex admin network requirements "do not turn on network access when the active sandbox keeps it off" (`CX/agent-approvals-security.md`).
- **Config reaches the agent as a whole document, not a patch stream.** Coder `GetManifest` returns one `Manifest` message; osquery's TLS plugin returns one config; Kubernetes kubelet takes a config file. AWS IoT shadows are the exception: a versioned `desired`/`reported` document with a computed `delta`.
- **Dynamic apply is the thing that gets walked back.** Kubernetes removed dynamic kubelet config and prefers "update kubelet configuration file and restart kubelet" (https://kubernetes.io/docs/tasks/administer-cluster/reconfigure-kubelet/ summary of KEP 281 deprecation). GitLab reloads most of `config.toml` live but not `listen_address`.
- **Reporting back is separate from receiving.** IoT `reported`, kubelet `node_config_assigned/active/last_known_good` metrics, Coder `UpdateLifecycle`/`UpdateStartup` RPCs.

## 2. Part A: sandboxing coding agents

### 2.1 Docker Sandboxes (`sbx`)

Source: `DK` pages overview, architecture, security, agents/claude-code; https://docs.docker.com/reference/cli/sbx/exec/.

- **Isolation: a microVM per sandbox**, "Full (hypervisor)", its own kernel and its own Docker daemon, image cache and packages. Trade-off quoted: higher resource overhead "for complete isolation" (`DK/architecture`).
- **Workspace:** optional. Without a path there is no host mount. With a path the host dir is shared live (filesystem passthrough, same absolute path by default). A "clone mode" mounts the repo read-only at `/run/sandbox/source` and gives the agent a private clone (`DK/architecture`).
- **Credentials:** all outbound TCP goes through a host proxy; HTTP(S) goes through a forward proxy that enforces policy and injects credentials; "the real credential stays on the host, and the agent sees only a sentinel value". Set with `sbx secret set anthropic`; with no key, `/login` inside Claude does OAuth, which stores a token in the sandbox (`DK/agents/claude-code`).
- **Network:** deny-by-default; UDP and ICMP blocked; sandboxes cannot reach each other; policy via `sbx policy allow network`, `sbx policy ls` (`DK/security`). Docker warns some default allowlist entries are broad wildcards such as `*.googleapis.com`.
- **MCP:** agents connect to one MCP gateway endpoint on the host side that brokers registered servers (`DK/architecture`).
- **Host sees user config?** No. Sandboxes "don't use your host's user-level configuration such as `~/.claude`" (`DK/agents/claude-code`).
- **Stdio from host:** `sbx exec -i SANDBOX COMMAND` keeps stdin open (reference above). Whether the exec stream is clean binary-safe stdio for JSON-RPC: **unverified**.
- **Docker's own warnings:** in direct mode "changes appear on your host immediately", review Git hooks, CI configs, Makefile, package scripts; the agent has sudo inside the VM; local stdio MCP servers run with host permissions; kit install commands run as root (`DK/security`).
- **Platform support and install requirements:** the pages fetched do not list them (**unverified**). It needs a Docker sign-in (`DK/get-started`), which a self-hosted denrei user may not want. The `sbx` CLI and local compute are free (`DK/overview`).
- **Opinion:** strongest option and the best credential story, but a third-party product with a login requirement; a runner should not hard-depend on it.

### 2.2 Anthropic: devcontainer, Bash sandbox, sandbox runtime

Sources: `CC/devcontainer`, `CC/sandboxing`, `CC/sandbox-reference`, `CC/sandbox-environments`, `SRT`, `CCR/*`.

- **Guidance for unattended runs:** use "the preconfigured dev container, any container or VM, or the sandbox runtime" with `--dangerously-skip-permissions`; "with no prompts to catch mistakes, the isolation boundary you choose is what protects your system" (`CC/sandbox-environments`). Run as non-root.
- **Warning, verbatim in substance:** even in a dev container with the flag, a malicious project can exfiltrate anything reachable inside, including `~/.claude` credentials; use only trusted repos; do not mount `~/.ssh` or cloud credential files; prefer repo-scoped or short-lived tokens (`CC/devcontainer`).
- **Reference container** (`CCR/devcontainer.json`): `--cap-add=NET_ADMIN --cap-add=NET_RAW`, volumes for `/home/node/.claude` and `/commandhistory`, `CLAUDE_CONFIG_DIR=/home/node/.claude`, `remoteUser: node`, `postStartCommand: sudo init-firewall.sh`. Anthropic says it is "a working example rather than a maintained base image".
- **Firewall script** (`CCR/init-firewall.sh`): flush rules, ipset of allowed IPs (GitHub `/meta` ranges, npm, `api.anthropic.com`, sentry, statsig, VS Code hosts), default DROP, verifies `example.com` fails. Weakness stated by the script's design: filtering by resolved IP at startup, no hostname check. Anthropic notes the firewall and its capabilities "are not required for Claude Code itself".
- **Auth persistence:** token, settings and session history live in `~/.claude`; account details in `~/.claude.json`. Mount a volume at `~/.claude` and set `CLAUDE_CONFIG_DIR` to the same path so the json lands inside it. For headless login use `ANTHROPIC_API_KEY` or `CLAUDE_CODE_OAUTH_TOKEN` from `claude setup-token`, or cloud provider env vars (`CC/devcontainer`). Include `${devcontainerId}` in the volume name for per-project state.
- **Org policy inside the box:** `/etc/claude-code/managed-settings.json` has top precedence; `permissions.disableBypassPermissionsMode: "disable"` prevents the flag. Anthropic notes a Dockerfile in the repo is not an enforcement point (`CC/devcontainer`).
- **Bash sandbox (bubblewrap on Linux, Seatbelt on macOS):** limits Bash, PowerShell and Monitor commands only; Read/Edit tools, hooks and local MCP servers run outside; "isn't a security boundary" (`CC/sandboxing`). In `bypassPermissions` mode an unlisted host connects "with no prompt" (`CC/sandbox-reference`). Inside an unprivileged container it needs `enableWeakerNestedSandbox` (`CC/sandbox-environments`).
- **Sandbox runtime `srt`** (beta research preview): wraps the whole process, including MCP servers and hooks, in the same Seatbelt/bubblewrap. Linux removes the network namespace; the only route out is host proxies on Unix sockets bind-mounted into the sandbox, bridged by `socat`. macOS allows outbound only to one localhost port. Empty allowlist means no network. Its proxy resolves each allowed host once, drops loopback, link-local and cloud-metadata addresses, then dials that address (`SRT` README). Needs `bubblewrap`, `socat`, `ripgrep`; Ubuntu 24.04+ needs an AppArmor tweak.
- **Opinion:** `srt` is the lightest "no Docker" boundary on both OSes, but Anthropic labels it beta and it covers only Claude. Not a general driver.

### 2.3 OpenAI Codex

Source: `CX/agent-approvals-security.md`, `CX/environments/cloud-environment`.

- **Local modes:** `read-only`, `workspace-write` (default `auto` preset, with `on-request` approvals), `danger-full-access`. Approvals can be turned off with `--ask-for-approval never`, independent of sandbox mode.
- **Mechanisms:** macOS Seatbelt via `sandbox-exec`; Linux `bwrap` plus `seccomp` by default; Windows has its own sandbox; WSL2 uses the Linux one. Landlock is only an alias in the test command.
- **Network:** off by default in `workspace-write`; `[sandbox_workspace_write] network_access = true` turns it on; `network_proxy` constrains only when network is already on.
- **In Docker:** the Linux sandbox may fail where the container blocks the namespaces `bwrap` needs; "if the container itself is the security boundary, run Codex inside it with `--sandbox danger-full-access`". Warns dev containers are not complete protection and Codex credentials are reachable.
- **Codex cloud:** container created, repo checked out, setup script runs **with** internet, then agent phase runs with internet off by default (limited or unrestricted optional), through an HTTP/HTTPS proxy. Secrets are decrypted only for setup and "removed before the agent phase starts". Containers cached up to 12 h. Image default `universal`. This is the cleanest "install deps online, run agent offline" model found.
- **Opinion:** for denrei, set Codex to `danger-full-access` plus `never` inside our sandbox, same as Claude `bypassPermissions`. The Linux-in-Docker `bwrap` failure is a reason not to stack sandboxes.

### 2.4 OpenHands

Source: https://docs.openhands.dev/openhands/usage/runtimes/docker (marked legacy), https://docs.openhands.dev/sdk/arch/overview.

- Topology is the opposite of ours: an **agent server** (FastAPI, HTTP and WebSocket) runs inside the container and the client talks to it over HTTP on a random host port; `DockerWorkspace` spawns it; API-key auth; tools run "alongside the agent" in the container.
- Mounts via `SANDBOX_VOLUMES=host:container[:mode]`; warning: "Anything mounted read-write into `/workspace` can be modified by the agent."
- Host-network mode pins ports and allows one sandbox at a time.
- Takeaway: a network server in the sandbox needs port mapping and auth. Our ACP agent speaks stdio, which avoids both.

### 2.5 microVMs, gVisor, Apple container, Lima

- **microsandbox** (https://github.com/zerocore-ai/microsandbox): libkrun microVMs, claims under 100 ms boot on M1, macOS Apple silicon, Linux with KVM, Windows with WHP; OCI images; host allowlist for hosts and ports; secrets "never enter the VM". Beta, with breaking changes warned. Transport for exec: **unverified**.
- **E2B** (https://docs.e2b.dev/): a hosted VM sandbox with `commands.run` and pause/resume. Firecracker, boot time and egress controls were not in the fetched page: **unverified**. Hosted, so it does not fit a runner that drives a local agent.
- **gVisor** (https://gvisor.dev/docs/): userspace kernel `runsc`, works as a Docker runtime on Linux; "may provide poor performance for system call heavy workloads". Linux only, not a macOS option.
- **Apple `container`** (https://github.com/apple/container): a lightweight VM per container, Apple silicon only, macOS 26 or later, "under active development"; mounts and `-i` behavior not documented on the README, **unverified**.
- **Lima/Colima, Kata, Firecracker standalone:** not fetched, **unverified**. Docker Desktop and Colima both give Docker on macOS by running one Linux VM that all containers share (general knowledge, **unverified** here).

### 2.6 Dev containers spec

Source: https://containers.dev/implementors/spec/.

- A project declares `image` or `build.dockerfile`, `features`, `mounts`, `containerEnv` (fixed at creation), `remoteEnv`, `remoteUser`, `capAdd`, `init`, and lifecycle commands (`onCreateCommand`, `postCreateCommand`, `postStartCommand`).
- The Dev Containers CLI exists (https://github.com/devcontainers/cli), and Claude ships a Feature `ghcr.io/anthropics/devcontainer-features/claude-code` (`CC/devcontainer`).
- Spec properties such as `mounts`, `capAdd` and `runArgs` are project-controlled, which is a risk if a repo can choose the sandbox's privileges. **Opinion:** the runner should read only `image`/`build`/`features`/`containerEnv`-like toolchain fields from a repo and ignore `runArgs`, `capAdd`, `privileged`, `mounts`.

### 2.7 Answers to the topology questions

**Topology options**

| Option | Evidence | Verdict |
| --- | --- | --- |
| Runner on host, agent in sandbox, one sandbox per session | Docker Sandboxes keep MCP gateway and credentials on the host; Codex cloud and Claude cloud keep tokens in a proxy outside | Matches the decision: Denrei credential stays with the runner |
| Runner and agent in one container | Claude dev container model | Puts the Denrei credential in the box; rejected by decision |
| One long-lived sandbox per agent identity, sessions inside | Docker persists a sandbox until `sbx rm` | Cheaper but sessions share a filesystem and processes; **Opinion:** only for the same project |

**Stdio across the boundary.** `docker run -i` and `docker exec -i` "keep STDIN open" (https://docs.docker.com/reference/cli/docker/container/run/); `sbx exec -i` does the same. For JSON-RPC, never use `-t`: a TTY merges stderr, rewrites newlines and echoes. Use `--init` so the agent's children are reaped, and read stderr separately. `docker run --rm -i` ties container life to the pipe (container dies when the runner closes stdin and the agent exits). Process-kill on runner crash is **unverified**; use a label and sweep on start.

**Mounts.** Project folder only, read-write. Everything the vendors warn about comes from extra mounts (`~/.ssh`, cloud creds). Agent home: a named volume at the agent's config dir (`~/.claude` plus `CLAUDE_CONFIG_DIR`; Codex home, **unverified** path). Read-only root (`--read-only`) with the volume and a tmpfs for `/tmp` is possible; whether Claude and Codex run under it was not tested, **unverified**. `.git/hooks` and `.git/config` are write-traps for the host: Claude's runtime denies writes there by default (`CC/sandbox-environments`); Docker advises reviewing them (`DK/security`).

**LLM credentials into the sandbox.** Ranked by what vendors show:
1. Host proxy injects the key (Docker). Strongest; needs our own proxy.
2. API key or `CLAUDE_CODE_OAUTH_TOKEN` as env var for the session only (Anthropic's Codespaces guidance). The agent can read it, but it is not the Denrei credential.
3. Login stored in a named volume (`~/.claude`). Persists, but is stealable (`CC/devcontainer`).
Bedrock/Vertex/Foundry credentials go in as env vars, not mounted files (`CC/devcontainer`).

**Network egress.** Open (Docker default for plain containers), allowlist via proxy (Docker Sandboxes, `srt`, Codex cloud), off (Codex local default, `--network none`). The Claude reference firewall needs `NET_ADMIN`, which weakens the box; a host-side proxy needs none. Domain allowlists leak through shared hosts: Anthropic warns of "domain fronting" (`CC/sandbox-reference`), Docker warns of wildcards. The model API host must be allowed; `claude.ai` and `platform.claude.com` for OAuth (`CC/sandbox-environments`).

**MCP from host without a token in the sandbox.** Options, from evidence:
- **Host gateway on a port:** Docker Desktop `host.docker.internal`; on Linux `--add-host host.docker.internal:host-gateway` (https://docs.docker.com/reference/cli/docker/container/run/). Anything in the container can call it, so it needs its own secret.
- **Unix socket bind mount:** `srt` bridges proxies this way on Linux. Docker Desktop's own example mounts `/run/host-services/ssh-auth.sock`. Mounting an arbitrary host socket across Docker Desktop's macOS VM: **unverified**.
- **Per-session secret:** `srt` states ids are attribution keys not a boundary and must be 128-bit random and unregistered at exit (`SRT` README). Same shape: a random per-session token that the runner's MCP endpoint maps to one session and one agent, and revokes at session end. It is not the Denrei credential, only a handle to a runner-side session.
- **Stdio MCP via the runner:** ACP `session/new` takes `mcpServers`; the Claude ACP adapter "sends a session's MCP servers and settings to Claude Code" (https://github.com/agentclientprotocol/claude-agent-acp). A bridge command running inside the container that relays to the host over one allowed channel is possible. **Unverified** as a pattern in any vendor docs.

**Image choice.** Vendor example is "not a maintained base image" (`CC/devcontainer`); Docker supplies agent templates with WORKDIR `/home/agent/workspace` (`DK/architecture`); Codex has `universal`. Users bring toolchains via dev container `image`/`build` (`CC/devcontainer`).

**Resource limits.** Docker: `--memory` (min 6m) with `--memory-swap`, `--cpus`, `--pids-limit` (https://docs.docker.com/engine/containers/resource_constraints/ and `docker run` reference); OOM kills containers before the daemon. Microsandbox/Apple container limits: **unverified**.

**Cleanup.** `--rm` removes the container and anonymous volumes, named volumes survive. Docker Sandboxes persist until `sbx rm`. Anthropic: review writable paths after unattended runs (`CC/sandbox-environments`).

**What each vendor warns about.** Summarized: Anthropic (credentials in `~/.claude` stealable; trusted repos only; network egress still leaks readable data); Docker (host-mounted workspace is writable by the agent, git hooks, broad wildcards, host stdio MCP); OpenAI (Linux sandbox may fail in Docker, credentials reachable); OpenHands (RW mounts); gVisor (syscall-heavy slowness).

## 3. Part B: configuring a runner remotely

### 3.1 GitHub Actions runner
- Labels set at registration with `config.sh --labels`; for existing runners they are edited in the GitHub UI or REST API (https://docs.github.com/en/actions/hosting-your-own-runners/managing-self-hosted-runners/using-labels-with-self-hosted-runners). So routing metadata is server-owned after enrollment.
- Update policy: server can send `RunnerRefreshMessage`; the host can opt out with `--disableupdate` (see `docs/research/runner-protocols-ci.md` section 2).
- The server cannot change `.runner`, work folder, or service config; those need the host (`.runner` described in the same file).

### 3.2 GitLab Runner
- **Server-side (editable in the UI or `PUT /runners/:id`):** tags, run untagged, protected, locked, paused, maximum job timeout (min 600 s) (https://docs.gitlab.com/ci/runners/configure_runners/, `runners_scope`).
- **Local `config.toml`:** `concurrent`, `check_interval`, executor and image settings, `custom_build_dir`, `builds_dir`, `direct_download` (the last "takes precedence over the `ARTIFACT_DIRECT_DOWNLOAD` job variable") (https://docs.gitlab.com/runner/configuration/advanced-configuration/, `configure_runners`). Local config wins over remote variables.
- **Live reload:** "checks for configuration modifications every 3 seconds and reloads if necessary", also on SIGHUP; `listen_address` needs a restart. `concurrent = 0` makes the process exit with a critical error. Validation "might not catch all possible problems".
- **Effective limits combine:** job timeout is the shorter of runner max and project timeout.

### 3.3 Buildkite agent
- Local config file or flags: `no-command-eval`, `no-plugins`, `allowed-plugins`, `allowed-repositories`, `allowed-environment-variables`, `no-local-hooks`, `hooks-path`, `tags` (https://buildkite.com/docs/agent/v3/configuration).
- `no-command-eval` exists "to protect your infrastructure from a scenario where Buildkite itself gets compromised" and a locked agent "refuses to run anything that is not a single argumentless invocation of a script" (https://buildkite.com/docs/agent/v3/self-hosted/security). `allowed-plugins` "is enforced by each agent based on its own configuration". The pages do not say in so many words "the server cannot override", but the threat model implies it.
- Hooks are host-owned code that run around every job; the server cannot replace them. Disabling local hooks also disables plugins.
- `allowed-repositories` was not in the security page; it is in the configuration page's option list.

### 3.4 Coder
- Template (Terraform) defines the workspace and agent; `GetManifest` is a unary RPC returning one `Manifest` with `environment_variables`, `scripts`, `apps`, `devcontainers`, `secrets`, `directory`, networking fields (https://raw.githubusercontent.com/coder/coder/main/agent/proto/agent.proto). The agent reports back via `UpdateLifecycle`, `UpdateStartup`, `UpdateStats`, `BatchUpdateMetadata`, `BatchUpdateAppHealths`.
- Metadata is batched: newer values replace waiting ones, written every 5 s or at 500 entries (https://coder.com/docs/admin/templates/extending-templates/agent-metadata).
- What the template author can't change on the host: not stated in fetched pages, **unverified**.
- Whether the agent re-fetches the manifest live: not in the proto (no streaming RPC found), so changes apply on the next agent start or fetch, **unverified** beyond that.

### 3.5 Tailscale
- Two layers: advertise, then admin approves, then client opts in. Routes need approval in the admin console (or `autoApprovers`), and on Linux "approval alone isn't enough" without `tailscale set --accept-routes` (https://tailscale.com/kb/1019/subnets).
- `--shields-up` is local-only; `--accept-dns` follows admin DNS settings but is the client's choice (https://tailscale.com/kb/1080/cli).

### 3.6 osquery
- TLS config plugin: client POSTs its `node_key`, gets one config document (schedule). "No concept of multiple configuration sources", so the server merges. If it cannot be retrieved "the client will exit non-0". A `node_invalid` flag forces re-enrollment (https://osquery.readthedocs.io/en/stable/deployment/remote/).

### 3.7 Kubernetes kubelet dynamic config (removed)
- Reasons: stuck in beta; graduation needed "better reliability promises" and a way to restrict which options may change; vendors had their own distribution; removed from the kubelet in 1.24. Preferred replacement: write the config file and restart (https://kubernetes.io/docs/tasks/administer-cluster/reconfigure-kubelet/ via KEP 281, https://github.com/kubernetes/enhancements/blob/master/keps/sig-node/281-dynamic-kubelet-configuration/README.md).

### 3.8 AWS IoT Device Shadow
- Document with `state.desired` (written by apps), `state.reported` (written by the device), and a computed `delta`, plus a monotonically increasing `version`. A device "can safely discard any messages that contain a version number older than the one it is tracking" because deltas may arrive out of order. On reconnect the device gets the current shadow and publishes its state (https://docs.aws.amazon.com/iot/latest/developerguide/iot-device-shadows.html).
- Rule from the doc: devices write only `reported`, apps write only `desired`.

### 3.9 Codex managed requirements
- Admin `requirements.toml` and MDM take precedence over user config; some keys, such as `allow_managed_hooks_only`, are honored only there and ignored in `config.toml` (https://github.com/openai/codex/blob/main/docs/config.md, `CX/agent-approvals-security.md`). The rule "a remote layer can restrict but not enable" appears in the network requirement quoted in section 1.

### 3.10 Patterns across Part B
- **Snapshot vs patch:** snapshots in Coder, osquery, kubelet file, GitLab config.toml; patches only in IoT shadow, where `version` makes them safe.
- **Apply-and-report:** IoT `desired`/`reported`/`delta`; kubelet assigned/active/last-known-good metrics; GitLab and Coder report job and lifecycle state.
- **Restart vs live:** kubelet gave up live apply; GitLab live-reloads most but not everything; Buildkite security flags are start-time.
- **Invalid on this host:** GitLab `concurrent = 0` and osquery fetch failure exit the process; kubelet dynamic config tried "last known good". None of the pages show a per-field "rejected on this host" report. **Opinion:** report it explicitly.
- **Local bound on remote:** Buildkite allowlists, Codex requirements, Tailscale `--accept-routes`, GitLab `direct_download` over job variable.

## 4. Lessons for denrei-runner

**Sandbox topology.** Runner on the host, one sandbox per session, agent inside. Evidence: Docker keeps credentials, proxy and MCP gateway host-side (`DK/architecture`, `DK/security`); Claude says run the whole agent in the boundary (`CC/sandbox-environments`); the decision forbids the Denrei credential in the box. Per-session also gives per-session mounts, limits and cleanup. **Opinion:** keep the project's agent-home volume per (agent, project) so logins and history survive across sessions.

**First driver: Docker, via a `SandboxDriver` seam.** Docker runs on macOS and Linux, `docker run -i` is documented, and `--init`, `--rm`, `--memory`, `--cpus`, `--pids-limit`, `--read-only`, `--network` are all documented. Docker Sandboxes (microVM) is the stronger boundary and the best credential story but needs a Docker login and its platform requirements were not documented in the pages I fetched (**unverified**); add it as a second driver behind the same interface. microVM libraries (microsandbox, Apple container) are beta or macOS 26 only: later, not first. **Opinion:** on Linux with plain Docker the kernel is shared; offer gVisor `runsc` as an opt-in runtime flag later.

**Image strategy.** Default to a denrei-published image per agent kind (Claude, Codex) with non-root `agent` user, `tini` via `--init`, and the ACP adapter pre-installed; Claude's own example is not a maintained base so do not depend on it. Let the project override with a user image or a dev container `image`/`build`, honoring only toolchain fields (`image`, `build`, `features`, `containerEnv`) and ignoring `runArgs`, `mounts`, `capAdd`, `privileged` from the repo.

**Mounts.** Project folder rw at a fixed path; a named volume for the agent home with `CLAUDE_CONFIG_DIR` set to it; tmpfs for `/tmp`; nothing else. Never `~/.ssh`, cloud creds or the Docker socket. Warn that `.git/hooks` and `.git/config` are writable by the agent (`CC/sandbox-reference`, `DK/security`); consider read-only mounts for those paths, as `srt` denies them.

**LLM credentials.** Order of preference: (1) a runner-side proxy that injects the key (later); (2) per-session env var (`ANTHROPIC_API_KEY` or `CLAUDE_CODE_OAUTH_TOKEN`) stored in the OS keychain on the host and passed with `-e` at start; (3) login in the agent-home volume, with the documented warning that the agent can read it (`CC/devcontainer`). Never put the Denrei OAuth token anywhere but the runner process.

**MCP exposure.** The runner serves one MCP endpoint per session and gives the agent a random 128-bit per-session secret, revoked at session end, as the only thing in the box (pattern from `SRT` per-command ids, which Anthropic itself calls attribution keys not a boundary, so the runner must scope each secret to one session and one agent). Transport: published on the host gateway (`host.docker.internal`, `--add-host ...:host-gateway` on Linux). Unix-socket mounts are cleaner on Linux but unverified through Docker Desktop on macOS, so test before choosing. Pass the endpoint through ACP `session/new` `mcpServers`. Keep the endpoint authorizing by session, never by a shared token.

**Network default.** Closed with an allowlist: model API hosts, the package registries the project asks for, and the host MCP gateway; open is a per-agent opt-in that the user sets locally. Enforce the allowlist from the host (an egress proxy plus `--network` on an internal network), not with in-container iptables, which needs `NET_ADMIN` (`CC/devcontainer`) and works only on IPs resolved at startup (`CCR/init-firewall.sh`). Block link-local and cloud metadata addresses like `srt` does. Consider Codex cloud's split: network in setup, none in the agent phase.

**Agent modes inside the box.** Claude `bypassPermissions` and Codex `danger-full-access` with approvals never, non-root user (Claude refuses root; `CC/sandbox-environments`). Do not nest the agent's own OS sandbox in Docker (Codex `bwrap` can fail there; Claude needs `enableWeakerNestedSandbox`). Keep question prompts working: bypass skips tool permission checks, not agent questions, as decided.

**Resource limits and cleanup.** Defaults for `--memory` (with equal `--memory-swap`), `--cpus`, `--pids-limit`, and a session wall-clock cap. `--rm` for the container, named volumes kept. Label containers `denrei.session=<id>` and sweep orphans at runner start (crash cleanup is **unverified** otherwise).

**Settings message shape.** Server sends a full snapshot, not patches: `{"revision": <int>, "settings": {...}}` over the existing WebSocket and again on every (re)connect. The runner replies `{"revision_received", "revision_applied", "status": "applied|partial|rejected", "errors": [{"path","reason"}], "effective": {...}}`. Reasons: Coder and osquery use one document; IoT shows the desired/reported split and that a version number lets the device drop stale updates (`aws iot-device-shadows`). Revisions are monotonic per runner; the runner ignores anything lower than what it holds. **No runner protocol change without the user's approval**: this message needs that sign-off before it is built, per `AGENTS.md`.

**Desired vs applied in the UI.** Show `settings` (desired), `effective` (reported) and per-field errors, with the revision in each. A setting rejected on this host shows as "not applied" beside the reason; the runner keeps running on the last good snapshot (the kubelet notion of last-known-good, `node_config_last_known_good`). **Opinion:** persist the last applied snapshot locally so the runner starts offline.

**Local-only settings (the server must never set these).** Evidence: Buildkite's `no-command-eval`, `no-local-hooks`, `allowed-*` lists are agent-local; Codex requirements and GitLab `direct_download` give local files precedence; Tailscale needs a local `--accept-routes` opt-in. For denrei-runner: the sandbox driver choice and an off-switch for sandboxing, allowed host mount roots, whether network may be open, allowed images and registries, maximum resource limits, credential sources (keychain items, env var names), the Denrei server URL and OAuth identity, and the local policy file's own path. The remote value is clamped by the local policy: the effective value is the stricter of the two (GitLab timeout rule; Codex "do not turn on network access when the sandbox keeps it off").

**Remote-settable.** Agent kind and model, display name, concurrency, max turn and session time, default network profile among the locally allowed ones, extra allowlist entries within the local bounds, image from the local allowed list, MCP tools exposed, idle timeout, log level.

**Live apply without breaking a running turn.** Kubernetes dropped live apply in favor of file plus restart (KEP 281); GitLab reloads live but carves out exceptions. **Opinion:** classify each setting. (a) Read at use time and safe to swap now: concurrency for new sessions, log level, idle timeout, allowlist for the next start. (b) Bound to a running sandbox: image, mounts, limits, network profile: apply to the next session only; the running turn keeps its snapshot and the report says "pending for session X". (c) Process-level: server URL, driver: local only, never remote. Store the snapshot as an immutable value, swapped atomically; each session captures the revision at start. Drain rather than kill: stop accepting new sessions on a restart-class change, wait for running turns to end, then reconfigure. A force-kill is a separate explicit user command.

**Invalid settings on this host.** Do not exit (osquery and GitLab `concurrent = 0` do, which is wrong for a runner holding live sessions). Reject the field, keep the last good value, report path and reason, and surface a banner in the UI.

## 5. Open questions (not answered by primary sources)

- Docker Sandboxes platform requirements and whether `sbx exec -i` is binary-safe for JSON-RPC.
- Unix socket bind mount through Docker Desktop on macOS for a user-created socket.
- Claude and Codex behavior under `--read-only` root and exact Codex home path inside a container.
- Whether a killed `docker run -i` client always stops the container.
- Apple container, microsandbox and Lima `exec` stdio behavior.

# NVIDIA OpenShell as a sandbox driver for denrei-runner

Researched 2026-12-14. Sources are the OpenShell repo and docs, read from a shallow clone of `main` at commit 09091a2 (2026-12-14), plus `gh` queries against GitHub. Nothing was installed or run, so every behavior claim is from docs, source or issues, not from a test. Anything not confirmed is marked **unverified**. Opinions are marked **Opinion**. The Docker Sandboxes (`sbx`) facts come from `docs/research/docker-sandboxes-and-agent-login.md`.

Shorthand:
- `REPO` = https://github.com/ai-openshell/openshell (main branch; `NVIDIA/OpenShell` redirects here)
- `DOCS` = `REPO/blob/main/docs`, the source of https://docs.nvidia.com/openshell/latest/

## 1. What it is, and its status

- OpenShell is "the safe, private runtime for fleets of autonomous AI agents". You declare in a policy what an agent may touch, and OpenShell enforces it (`REPO/blob/main/README.md`).
- It is not a framework. It sits under agent harnesses (Claude Code, Codex, OpenCode, Copilot CLI) and adds a gateway, policy-enforced egress and credential handling (https://www.nvidia.com/en-us/ai/openshell/, https://blogs.nvidia.com/blog/secure-autonomous-ai-agents-openshell).
- Repo: `ai-openshell/openshell`, created 2026-02-24, written in Rust, 22,457 stars, 2,204 forks, not archived, last push 2026-12-14 (`gh repo view`). The README says "OpenShell is now part of the CNCF! Development has moved to ai-openshell/openshell" (README note). The NVIDIA repo remains as a redirect.
- Version: v0.1.12, published 2026-12-08 (`gh release list`). Weekly stable tags since v0.1.6 on 2026-10-27: v0.1.7 (11-03), v0.1.8 (11-10), v0.1.9 (11-17), v0.1.10 (11-24), v0.1.11 (12-01).
- Release policy: "Tagged stable releases generally go out every week." Stable interfaces stay backward compatible across patches. "Interfaces marked Experimental may change or be removed in a patch release." Security fixes cover the latest minor and the previous one (`DOCS/about/support-matrix.mdx`).
- The README says 0.1.x brought "new isolation primitives, an expanded extension surface, and new APIs", with an upgrade guide, and `DOCS/upgrade/0-1-0`. One pre-0.1.0 breaking change is documented: `sandbox create --from ./Dockerfile` no longer builds (`DOCS/how-it-works/sandboxes/overview.mdx`, line 210).
- **Opinion:** it is pre-1.0 but fast moving, with a written compatibility policy. Pin the version and re-test on every upgrade.
- Telemetry: anonymous counts are on by default. Disable with `OPENSHELL_TELEMETRY_ENABLED=false` on the gateway (README).

## 2. Isolation model

OpenShell has two layers: an outer boundary built by a pluggable "compute driver", and an inner process sandbox built by the same Rust runtime in every driver (`DOCS/about/architecture.mdx`, `DOCS/how-it-works/sandboxes/runtimes.mdx`).

Outer boundary, one gateway uses one driver at a time:

| Driver | Boundary | Status in the support matrix |
| --- | --- | --- |
| `docker` | container on a Docker daemon | "Supported for local development and single-machine gateways" |
| `podman` | rootless container | "Supported for rootless local and workstation workflows" |
| `vm` | microVM, libkrun based, own VM per sandbox | "Supported for VM-backed sandboxes"; opt in, "never auto-detected" |
| `kubernetes` | pod, needs the Agent Sandbox controller | supported via Helm chart |
| `mxc` | native Windows | on the `windows` branch |

Inner layer, from `DOCS/security/best-practices.mdx` and `DOCS/about/support-matrix.mdx`:
- Landlock is required, ABI 3 or newer (Linux 6.2+). It enforces file policy. Launch "fails closed" if Landlock is off.
- seccomp is required. It blocks `mount`, `pivot_root`, `umount2`, `bpf`, `ptrace`, `io_uring_setup`, `setns` and the new mount API. `unshare` and `clone` with `CLONE_NEWUSER` get `EPERM`.
- The workload runs as non-root with no Linux capabilities and `no_new_privs`.
- Sockets: only `AF_UNIX`, `NETLINK_ROUTE` and brokered `AF_INET` and `AF_INET6` are allowed. `AF_PACKET` and `AF_VSOCK` fail.
- The outer fence leaves the workload with "network=none"; all TCP and DNS go through a supervisor outside the workload (Docker section of `runtimes.mdx`).
- A trusted supervisor holds credentials and opens upstream connections. The in-sandbox runtime "does not hold provider credentials" (support matrix).
- The VM driver caveat: libkrun "does not confine a compromised guest kernel to the configured source directory" for bind mounts (`runtimes.mdx`).

## 3. Hosts

From `DOCS/about/support-matrix.mdx` and the README quickstart:

| Host | Status | Notes |
| --- | --- | --- |
| Linux Debian or Ubuntu, x86_64 and arm64 | Supported | CLI is a static musl binary. Gateway needs glibc 2.28+. Other distros are not in the table; Rocky 8, RHEL 8 and Fedora 32+ are named only as glibc-compatible for the gateway binary. |
| macOS Apple Silicon | Supported | Runs through Docker Desktop; the kernel features run "inside the Docker Desktop Linux VM". The VM driver uses Hypervisor.framework. |
| Windows WSL 2 with Docker Desktop | Experimental | |
| Native Windows (MXC) | `windows` branch only | |

- Intel Macs are not listed. Their support is **unverified**.
- Software: Docker or Docker Desktop 28.0 or newer for the Docker driver; Podman 5.x with cgroups v2 for Podman; KVM on Linux for the VM driver.
- Kernel: Linux 6.2+ with Landlock enabled. "A kernel version alone does not establish support"; the sandbox probes at launch.
- GPU is optional. `--gpu` uses NVIDIA CDI devices (Docker, Podman) or `nvidia.com/gpu` (Kubernetes). No GPU is needed for plain coding agents (`runtimes.mdx`).

## 4. License and login

- License: Apache 2.0, open source (`REPO/blob/main/LICENSE`, GitHub license field).
- No account was found in the docs. The installer sets up the CLI and a local gateway: `curl -LsSf .../install.sh | sh`, then `openshell sandbox create` (README). The default image `nvcr.io/nvidia/base/ubuntu:24.04` is pulled from NVIDIA's registry; whether it needs an NGC login is **unverified** (the docs list no credential step).
- The gateway has its own opt-in auth (mTLS, OIDC, bearer tokens). It is off by default for local use (`DOCS/how-it-works/gateways/authentication.mdx`).
- **Opinion:** no vendor login, which is the main advantage over `sbx`.

## 5. CLI and API surface

- CLI `openshell`: `sandbox create|connect|exec|stop|start|delete|ssh-config|logs`, `provider`, `profile`, `policy`, `gateway` (`DOCS/how-it-works/sandboxes/overview.mdx`).
- `sandbox create` flags seen: `--name`, `--from`, `--cpu`, `--memory`, `--gpu`, `--env`, `--env-from`, `--label`, `--provider`, `--detach`, `--no-keep`, `--upload`, `--restart-policy`, `--driver-config-json`, `--output json`. The trailing `-- cmd` is the main process.
- API: the gateway speaks gRPC (`proto/openshell.proto`). It includes `ExecSandbox` (streaming) and `ExecSandboxInteractive` (bidirectional stream).
- SDKs: Python (`uv add openshell`), TypeScript, Go and Rust (`cargo add openshell-sdk --git ...`) (README). SDKs "do not install the CLI" and need a running gateway.
- Extensibility: out-of-tree compute drivers over a Unix socket, policy middleware, interceptors (`DOCS/extensibility/`, `runtimes.mdx` "Extension Drivers").
- Architecture cost for denrei: a gateway process must run on the host (installed by `install.sh`, a package, or a container) in addition to the runner. **Opinion:** it is one more daemon the runner must install, start and version-match.

## 6. Stdin and stdout piping with no TTY

From `DOCS/how-it-works/sandboxes/overview.mdx` ("Execute a Command in a Sandbox"):

```
openshell sandbox exec -n <sandbox> [--workdir DIR] [--timeout SECS] [--no-tty] [--no-login-shell] [--env KEY=VALUE]... -- <command>
echo "hello" | openshell sandbox exec -n my-sandbox -- cat
```

- Flags quoted: `-n, --name`, `--workdir`, `--timeout` ("`0` disables the timeout"), `--tty` ("Force TTY allocation"), `--no-tty` ("Disable TTY allocation even when attached to a terminal"), `--no-login-shell`, `--env`.
- "OpenShell allocates a TTY automatically when both stdin and stdout are terminals." With pipes on both, no TTY is allocated, so ACP over stdin and stdout is the intended non-TTY case.
- "The command's exit code is propagated to the CLI."
- Stdin: "The CLI closes remote stdin when the pipe reaches EOF and continues reading command output until the command finishes." The CLI waits "at most 200 ms for piped stdin to reach EOF" before it starts the command; input then streams as it arrives.
- Limit: the supervisor caps pending stdin at 4 MiB per exec channel. If the command reads slower than input arrives, the exec fails with exit code 74 ("process stdin buffer is full"). Output is backpressured, not capped.
- By default the command runs through `bash -lc`. Use `--no-login-shell` for a clean spawn.
- Raw gRPC clients get the same stream with no CLI: `ExecSandboxInteractive`; "ending the request stream closes stdin" (same section).
- **Unverified:** binary safety for very long-lived streams, behavior when the host `openshell` process is killed (does the child die?), and whether the 4 MiB cap bites a chatty agent that streams large tool output into stdin. A spike is needed: run `claude-agent-acp` through `--no-tty`, push 10 MiB of JSON-RPC both ways, then kill the host process.

## 7. Custom images

- "OpenShell accepts standard Linux OCI images." Select one with `--from registry/image:tag`, or from a local `docker` or `podman` image, or from a rootfs tar (`DOCS/about/support-matrix.mdx`, "Workload Images"; `overview.mdx` lines 181 to 226).
- The default image has no agent CLI. You build an image with `claude-agent-acp` or `codex-acp` installed (the GitHub tutorial says to use "an OCI image you built with Claude Code, `git`, and the GitHub CLI installed", `DOCS/tutorials/github-push-access.mdx`).
- `--from` does not build Dockerfiles; build with `docker build` first (`overview.mdx`).
- Version switching from the Denrei UI is then one image tag per session. This is simpler than `sbx`, whose local custom-image support is unverified.

## 8. Mounts and volumes

From `runtimes.mdx` ("Docker Mounts", "MicroVM Mounts"), passed through `--driver-config-json`:
- Docker and Podman: `volume` (named volume, optional `subpath` on Docker, `read_only` defaults to true), `tmpfs`, and `bind` (absolute host path).
- Bind mounts are gated: they need `allow_driver_config = true`, `enable_bind_mounts = true` and `resource_admission.enabled = false`, and the page warns they "can bypass workspace isolation and filesystem policy".
- Named volumes must carry the label `openshell.ai/sandbox-attachable=true`.
- Workspace: `/sandbox` by default. `persist_workspace = true` gives a driver-owned volume that survives stop and start (Docker), and is removed on delete.
- VM driver: virtiofs bind mounts; at most 3 on x86_64 hosts and 32 on arm64; no single files or symlink sources. UID and GID must match the gateway user for write access (`sandbox_uid`, `sandbox_gid`).
- Fit: repo clone as a bind mount and a home volume as a named volume are both expressible. The repo mount needs the admission opt-out.
- A Git clone could instead be uploaded with `--upload` (not combinable with a main command, `overview.mdx` line 77), which does not fit a live checkout.

## 9. Network and egress policy

From `DOCS/how-it-works/policies/network-rules.mdx` and `DOCS/security/best-practices.mdx`:
- Deny by default. Every outbound connection is checked against `network_policies`. Rules pair `endpoints` (host, port, optionally protocol, method and path rules) with `binaries` (real executable paths). "A rule also applies to processes that a listed binary starts."
- Executable hashes are recorded at first use; a changed file is denied later.
- L7 filtering: REST methods and paths, WebSocket, GraphQL, MCP and native TCP. Cedar policies and a formal policy prover are available (`DOCS/how-it-works/policies/cedar.mdx`, `prover.mdx`).
- Live edits: policies update on a running sandbox via the gateway; filesystem and process settings need sandbox re-creation (best-practices table).
- Advisor and approvals: denials can be approved by a human from outside the sandbox (README, `run-your-first-agent`).
- Corporate proxy chaining is built in (`https_proxy`, `proxy_*` options in the driver config).
- Fit: this is richer than the `sbx` policy set (host and method rules only) and is enforced by OpenShell's proxy, so a runner-owned allowlist maps to a generated policy YAML.

## 10. Credentials

From `DOCS/how-it-works/providers/overview.mdx`:
- "Providers" are named credentials stored in the gateway. A provider attached to a sandbox hands the workload only placeholders; the supervisor proxy resolves a placeholder "immediately before forwarding" to an approved host. A placeholder sent to another host "fails closed". The agent never sees the real value, the same shape as `sbx` proxy injection.
- Claude profile: `providers/claude-code.yaml` injects `ANTHROPIC_API_KEY` or `CLAUDE_API_KEY` as the `x-api-key` header only to `api.anthropic.com` (and telemetry hosts).
- The docs say: "`ANTHROPIC_API_KEY` is an API key from console.anthropic.com, not a subscription token. Subscription users must generate a separate API key." So Claude subscription OAuth is not covered by the provider model. Whether a `/login` done inside the sandbox works (the file lives in the workload, not behind the proxy) is **unverified**.
- Plain `--env KEY=VALUE` works but the docs warn the agent can read it; use a provider to hide a secret (`overview.mdx` line 409).
- Codex or ChatGPT subscription login: not found in the docs. **Unverified**. API key use through the `openai` provider is documented.

## 11. Docker and `docker compose` inside the sandbox

- Not documented as supported. I found no page, flag or example for running a Docker daemon in a sandbox (searched the docs for `dockerd`, "docker compose", nested containers). The only compose hits are about running the gateway itself (`DOCS/how-it-works/gateways/container-deployment.mdx`).
- The security design rules it out for the container drivers. The workload has no capabilities, seccomp denies `mount`, `pivot_root`, `unshare(CLONE_NEWUSER)`, `setns` and `bpf`, and the network is `none` with only brokered TCP and `AF_UNIX` and `NETLINK_ROUTE` sockets (`best-practices.mdx`, "Seccomp Filters"). Both dockerd and rootless Docker need these calls. This is my inference from those rules, not a stated limit; the VM driver applies the same inner runtime, so I expect the same result there (**unverified**).
- Containers started by a nested daemon would also need network paths through the supervisor's TCP broker; **unverified** whether pulls and published ports would work at all.
- The workaround is to give the sandbox the host Docker socket. That hands the agent root on the host, which breaks the hard requirement. Not an option.
- **Opinion:** this is the decisive gap. OpenShell is built to deny what `docker compose` needs.

## 12. Use with Claude Code and Codex today

- The README and NVIDIA pages list Claude Code, Codex, GitHub Copilot CLI, OpenCode, OpenClaw and others (https://www.nvidia.com/en-us/ai/openshell/, README).
- Doc usage: `openshell sandbox create --from <image> --provider my-claude -- claude` (`DOCS/tutorials/github-push-access.mdx`). The path is a human attaching to an interactive TUI.
- Skills for agents to drive OpenShell: `npx skills add ai-openshell/openshell` (README).
- No ACP integration or `claude-agent-acp` or `codex-acp` example was found (searched the docs; **unverified** elsewhere).
- The docs mention a Codex App Server running with a raw capability outside the sandbox (`overview.mdx` line 637); not read in detail.

## 13. Comparison

| Row | OpenShell | Docker Sandboxes (`sbx`) | Plain Docker plus Sysbox |
| --- | --- | --- | --- |
| Isolation | Docker or Podman container, or libkrun microVM; plus Landlock, seccomp, no caps, supervisor proxy | microVM per sandbox with its own Docker daemon (sbx note A7) | container with user-namespace remapping; Sysbox claims nested system containers (not re-read here; see `agent-sandboxes-and-runner-config.md`) |
| Hosts | Debian or Ubuntu Linux, macOS Apple Silicon via Docker Desktop; Windows experimental | Ubuntu 24.04+, macOS 14+ Apple silicon, Windows 11 (sbx note A1) | Linux only |
| Login | None found for OpenShell; vendor login not needed | Docker account login required | None |
| Docker inside | No; seccomp and caps block it by design, not documented as supported (inferred) | Yes, per-sandbox daemon | Yes, the main reason to pick Sysbox |
| Stdio piping | `sandbox exec --no-tty -- cmd`; gRPC `ExecSandboxInteractive`; 4 MiB stdin buffer | `sbx exec -i --no-progress`; fidelity unverified | `docker exec -i`, well known |
| Custom images | Any OCI image via `--from` | `-t` template; local custom images unverified | Any image |
| Network policy | Deny by default; host, port, binary, HTTP method and path rules; live edits | Deny by default; host and path rules; Docker proxy | None built in; build with iptables or a proxy |
| Maturity | v0.1.12, weekly releases since Oct 2026, CNCF, 22k stars | Proprietary CLI, experimental parts | Sysbox maturity not re-checked here |
| License | Apache 2.0 | Proprietary, free for local use | Sysbox is Apache 2.0 (**unverified** here) |

## Fit for denrei-runner

1. Blocker: no `docker compose` inside. The agent's seccomp filter and zero capabilities deny the syscalls a Docker daemon needs, and the docs offer no nested-Docker mode (section 11). The only route is mounting the host Docker socket, which gives the agent host root. This fails the hard requirement.
2. Stdio is a good fit. `sandbox exec --no-tty -- claude-agent-acp` pipes stdin and stdout with an exit code, and the gRPC `ExecSandboxInteractive` stream avoids the CLI. The 4 MiB stdin buffer and the child-cleanup behavior need a spike (section 6).
3. Login is a good fit: Apache 2.0, no vendor account, unlike `sbx`. The runner would still need a running OpenShell gateway, which is a second daemon to install and keep version-matched with the CLI.
4. Custom images fit: any OCI image through `--from`, so "claude-agent-acp at version A or B, or `codex-acp`" is one tag per session (section 7).
5. Mounts fit with a catch. A named labelled volume covers the home volume. The git clone as a bind mount needs `enable_bind_mounts` and `resource_admission` switched off, which is the safety net for mounts (section 8).
6. Credentials fit for API keys through providers (the agent never sees the key). They do not cover Claude or ChatGPT subscription logins, which Denrei's remote login plan relies on. Those would live in the home volume, readable by the agent.
7. Host coverage is narrower than a Docker-only driver: Debian or Ubuntu and Apple Silicon. The Docker driver needs a Docker socket, and access to that socket is itself root on the host (**Opinion**). Podman rootless avoids this on Linux. The VM driver needs KVM.
8. Recommendation: do not use OpenShell as the primary driver while `docker compose` is required. Keep it as a candidate second driver for agents that do not need a Docker daemon, behind a narrow `SandboxDriver` interface. Keep Sysbox or `sbx` as the primary candidates.

## Open questions

- Can any OpenShell driver, including `vm`, run a nested Docker daemon, or is there a planned flag? Ask upstream or test a VM sandbox with `dockerd`.
- Is `sandbox exec --no-tty` binary-safe and unbuffered for hours-long JSON-RPC, and does killing the host CLI kill the child?
- Is 4 MiB of pending stdin enough for a worst-case ACP message burst?
- Does a Claude `/login` credential file in the home volume work, given the provider model covers API keys only? Same for `codex login`.
- Does the default image on `nvcr.io` need an NGC login on a clean machine?
- Can the runner embed the gateway or reuse an existing one per host, and what auth does the local gateway use by default?
- Which Linux distros besides Debian and Ubuntu work for the Docker, Podman and VM drivers?
- How much start-up time and disk does a sandbox cost on each driver (not measured)?

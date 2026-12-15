# How coding agents run a project's tests

Research date: 2026-12-14. Primary sources only; unconfirmed items are marked "unverified".

## Question

How do hosted and self-hosted coding agents run a project's tests that need services, `docker compose` or Testcontainers? Denrei puts Claude Code or Codex in one sandbox per session (Docker Sandboxes, Docker plus Sysbox, later NVIDIA OpenShell).

## 1. OpenAI Codex cloud

  https://learn.chatgpt.com/docs/environments/cloud-environment
- Definition: a setup script, plus an optional maintenance script that runs when a cached
  container resumes. The default image is `universal`; versions are pinned in settings.
  Same URL as above.
- Internet: "Setup scripts run with internet access." Agent internet access is off by
  default, with limited or unrestricted options, all through an HTTP/HTTPS proxy. Same URL.
- Caching: on a cache miss Codex clones the repo, runs setup and caches the result. Editing
  the scripts, env vars or secrets invalidates the cache. Same URL.
- Image: `ghcr.io/openai/codex-universal` is a reference image. It preinstalls language
  runtimes chosen by `CODEX_ENV_*` variables. The README does not mention Postgres or other
  services. https://github.com/openai/codex-universal
- Docker and services: the official environment page does not say whether Docker or
  service containers work (unverified from the docs). An OpenAI community forum thread
  reports that a Docker install in setup hit kernel limits on user namespaces and could not
  run an image, and that setup hung waiting for the daemon. A staff reply said requests for
  containerized services and devcontainer support were passed on, with no timeline. This is
  forum evidence, not documentation.
  https://community.openai.com/t/codex-docker-in-docker-in-environment-setup/1272369

## 2. Claude Code on the web and Claude Code GitHub Actions

Cloud sessions:
- Isolation unit: a fresh VM per session, Ubuntu 24.04 on x86_64, with the repo cloned and
  toolchains preinstalled. https://code.claude.com/docs/en/cloud-environments.md
- Definition: a saved cloud environment with network level, env vars and a setup script.
  The script runs as root. Same URL.
- Docker: the installed-tools table lists `docker`, `dockerd` and `docker compose`.
  "Docker is available for running containerized services. Ask Claude to run
  `docker compose up`." Same URL.
- Services: PostgreSQL 16 and Redis 7.0 are preinstalled but not running; Claude starts
  them with `service postgresql start` and `service redis-server start`. Same URL.
- Caching: when setup finishes in roughly five minutes, Anthropic snapshots the filesystem
  and reuses it. Pulled Docker images carry over; running processes and `docker compose up`
  stacks do not. The cache expires after roughly two days. Same URL.
- Internet: network access is a per-environment level. A new environment starts at Limited
  with package managers allowed (an allowlist that includes Docker Hub registries). Setup
  installs need that access; None makes installs fail. Same URL.
- Base image: replacing it is "not supported yet"; install on top, or run your own image
  with `docker compose`. Same URL.
GitHub Actions integration:
- `claude-code-action` runs as a step on a GitHub-hosted runner (`runs-on: ubuntu-latest`
  in the examples) and consumes Actions minutes.
  https://code.claude.com/docs/en/github-actions
- Docker and services come from the runner and workflow `services:` (not documented there; unverified). Each run is a fresh runner.

## 3. GitHub Copilot coding agent (cloud agent)

  option that does not support Actions setup steps, custom compute or self-hosted runners.
  https://docs.github.com/en/copilot/concepts/agents/cloud-agent/about-cloud-agent
- Definition: `.github/workflows/copilot-setup-steps.yml` with one job named
  `copilot-setup-steps`. Only `steps`, `permissions`, `runs-on`, `services`, `snapshot` and
  `timeout-minutes` (max 59) are honored. It must be on the default branch.
  https://docs.github.com/en/copilot/how-tos/use-copilot-agents/coding-agent/customize-the-agent-environment
- Docker: the customization page does not mention Docker. A standard Ubuntu runner ships
  Docker, but I did not find Copilot docs that say the agent may use it (unverified).
- Services: `services` is a permitted job key, so Actions service containers are the
  intended route; the page does not explain it further.
- Internet: an integrated firewall limits agent traffic; self-hosted runners must disable
  it. Same customization URL.

## 4. Google Jules

  https://jules.google/docs/environment/
- Definition: a setup script entered on the repo's Configuration page, or inferred from
  `agents.md` and `readme.md`. Same URL.
- Docker: the environment check lists Docker 28.2.2 and Docker Compose v2.36.2. The page
  does not explain how Jules uses them, so nested-daemon behavior is unverified. Same URL.
- Snapshot: "Run and Snapshot" saves the environment after a successful setup and reuses
  it for later tasks on that repo. Same URL.
- Internet: the page does not say (unverified).

## 5. Cursor cloud agents (formerly background agents)

Cursor docs URLs redirect (308) to `docs.grok.com`; the reason is unverified. Source: https://docs.grok.com/build/agents-window/cloud-agent/setup.md

- Isolation unit: "isolated Ubuntu or Windows environments" (VM level not stated).
- Definition: `.cursor/environment.json` with `baseInstall`, `install`, `start`,
  `terminals`, `build` (a Dockerfile), `image`, `snapshot`, `repositoryDependencies`,
  `clone`.
- Docker: "Cloud agents support Docker workflows, which suit full-stack repos that run
  many services." Simple setups install Docker in the Dockerfile and start the daemon in
  `start` (`sudo service docker start`). This is a real nested daemon in the VM.
- `install` runs at Build time, `start` on every agent start, `terminals` run in a shared
  tmux session after `start`. Processes do not persist from Builds.
- Cache: a Build keeps disk state; a `snapshot` can be the base image.
- Internet: environments should have "network access a developer would use"; private
  networks and VPN are a separate setting. Secrets are stored in the dashboard.

## 6. Devin

  not persist back. https://docs.devin.ai/onboard-devin/environment/blueprints
- Definition: a YAML "blueprint" (org level, repo level, and an enterprise tier). A build
  turns it into a snapshot (described as a Docker image). Config changes trigger a rebuild.
  Same URL. Older "Machine Configuration" is being migrated to blueprints.
  https://docs.devin.ai/onboard-devin/environment/migration.md
- Docker: a scenarios page shows installing Docker and Compose as shared org-level setup
  steps. I found no documented blueprint fields for Compose files or service start
  (unverified). https://docs.devin.ai/onboard-devin/environment/scenarios.md
- Snapshots: one active snapshot per platform per org. Same blueprints page.
- Internet during build versus agent work: unverified.

## 7. OpenHands

  process ("unsafe, but fast"), or remotely.
  https://docs.openhands.dev/openhands/usage/runtimes/overview
- Definition: prebuilt `ghcr.io/openhands/agent-server:latest-python` or a custom image via
  `DockerDevWorkspace`. https://docs.openhands.dev/sdk/guides/agent-server/docker-sandbox
- OpenHands Enterprise 0.18.2+ documents "docker in sandbox": one Kubernetes pod per
  sandbox, nested containers unprivileged with user-namespace remapping, the host socket
  never mounted, the standard image ships Docker, Buildx and Compose. It needs the
  hardened runtime, which needs Linux kernel 6.3 or newer. The standard runtime does not
  support Docker inside. A self-hosted option works only with `--privileged`.
  https://docs.openhands.dev/enterprise/docker-in-sandbox

## 8. Others

Factory (Droid):
- A devcontainer plus filepath filters. An agent on an Amazon Linux VM starts the
  devcontainer with the Devcontainer CLI and runs tests with `devcontainer exec`. Cloud
  Templates are deprecated in favor of Droid Computers.
  https://docs.factory.ai/onboarding/cloud-development-environments/setup-guide
- Docker Compose inside the devcontainer: unverified.

Ona (formerly Gitpod):
- "Ona fully supports Development Containers" (`devcontainer.json`). Multi-container
  setups use Docker Compose; the example adds the `docker-in-docker:2` feature. Built
  images are cached when the image cache is enabled.
  https://ona.com/docs/ona/configuration/devcontainer/overview
- Isolation unit: not stated on that page (unverified).

Coder:
- Documents four ways to give a workspace Docker: Sysbox (secure docker-in-docker),
  Envbox (Sysbox in an image; the outer container must be privileged), rootless Podman
  (needs FUSE or native overlay on kernel 5.13+, one nesting level), and a privileged
  sidecar ("Workspaces can break out to root on the host machine").
  https://coder.com/docs/admin/templates/extending-templates/docker-in-workspaces

GitHub Codespaces and the devcontainer spec:
- Each codespace is a dev container on a VM; `devcontainer.json` defines it.
  https://docs.github.com/en/codespaces/setting-up-your-project-for-codespaces/adding-a-dev-container-configuration/introduction-to-dev-containers
- The `docker-in-docker` feature (`ghcr.io/devcontainers/features/docker-in-docker:4`)
  installs Moby and Compose. https://github.com/devcontainers/features/tree/main/src/docker-in-docker
  Whether it needs a privileged container is not stated on that page (unverified; the
  feature's metadata is the place to check).

DevPod and Sourcegraph Amp: no primary docs found (unverified).

## 9. Testcontainers itself

  socket mounted and the source directory mounted at the same path. Docker-in-Docker is
  "an instrument of last resort". The page does not cover rootless.
  https://java.testcontainers.org/supported_docker_environment/continuous_integration/dind_patterns/
- Supported environments: Docker on Linux, Docker Desktop, and Testcontainers Cloud as a
  valid runtime. Rootless is covered only for Podman, with Ryuk disabled
  (`TESTCONTAINERS_RYUK_DISABLED=true`). Sysbox is not mentioned.
  https://java.testcontainers.org/supported_docker_environment/
- Testcontainers Cloud offloads containers to a remote daemon, so no local daemon, no
  privileged mode and no socket exposure. It needs an account, a service account token
  (`TC_CLOUD_TOKEN`) and a client step in CI.
  https://www.docker.com/blog/testcontainers-cloud-vs-docker-in-docker-for-testing-scenarios/
  The same post lists DinD problems: privileged mode, storage driver conflicts, cgroup
  nesting, slowness.
- Docker Sandboxes: each sandbox has its own kernel and a private Docker daemon, and the
  agent has root inside without reaching the host daemon. A Docker blog run executed
  Testcontainers with a PostgreSQL container inside the sandbox, passing the sandbox socket
  to a Maven container and setting `TESTCONTAINERS_HOST_OVERRIDE`. It validated hosted
  `ubuntu-24.04`; self-hosted runners need KVM.
  https://www.docker.com/blog/running-ai-agents-in-github-actions-with-docker-sandboxes/
  Architecture: "Each sandbox maintains its own Docker daemon state, image cache, and
  package installations." https://docs.docker.com/ai/sandboxes/architecture/
- Sysbox: runs Docker-in-Docker without privileged containers or socket mounts, using user
  namespaces. Containers share the host kernel, so isolation is weaker than a VM. It is a
  community project with best-effort support and a supported-distro list.
  https://github.com/nestybox/sysbox
- NVIDIA OpenShell: not researched here; the premise that it blocks nested Docker comes
  from the task brief (unverified).

## Comparison table

| Product | Isolation unit | Environment defined by | Docker or compose | Services | Cached between runs | Internet setup vs agent |
|---|---|---|---|---|---|---|
| Codex cloud | container | setup script, `universal` image | not documented; forum says it failed | install directly in script | container cache, up to 12 h | setup on; agent off by default |
| Claude Code web | VM per session | env settings plus setup script | docker, dockerd, compose present | Postgres 16 and Redis 7 preinstalled, started by hand | filesystem snapshot, ~2 days, setup under ~5 min | levels: Limited default, None, Full; setup needs registry access |
| Copilot agent | Actions runner | `copilot-setup-steps.yml` | not documented | `services:` key honored | `snapshot` key honored (unclear) | firewall for agent |
| Jules | short-lived VM | setup script | Docker 28 and Compose 2 listed | not documented | snapshot | not stated |
| Cursor | Ubuntu or Windows env | `environment.json`, Dockerfile | nested daemon, started in `start` | compose in `start` | Build and snapshot | developer-like access |
| Devin | VM from snapshot | YAML blueprint | install as a step (compose unverified) | not documented | snapshot per platform | not stated |
| OpenHands Enterprise | pod, hardened runtime | sandbox image | nested daemon, unprivileged, kernel 6.3+ | compose in sandbox | not stated | by network placement |
| Ona | not stated | `devcontainer.json` | compose, docker-in-docker feature | compose | image cache | not stated |
| Codespaces | dev container on VM | `devcontainer.json` | docker-in-docker feature | compose | prebuilds | not stated |
| Docker Sandboxes | microVM | template, agent kit | private daemon per sandbox | compose inside | per-sandbox state | policy per sandbox |

## Patterns

1. A full VM per session with a real Docker daemon inside. Cursor, Claude Code web, Jules
   (Docker listed), Docker Sandboxes, Codespaces. Tests use `docker compose` and
   Testcontainers unchanged.
2. A setup script run once, then a snapshot of the disk. Claude Code web, Codex, Jules,
   Cursor, Devin, Copilot (`snapshot`). Running processes are never snapshotted, so
   services start per session. Pull images in setup so they sit on disk.
3. Preinstalled native services, no containers. Claude Code web ships Postgres and Redis;
   Codex users install Postgres in the setup script. Fast and works where nested Docker
   does not.
4. A devcontainer as the environment definition. Codespaces, Ona, Factory (via the
   Devcontainer CLI). Compose and the docker-in-docker feature cover service needs.
5. Actions runner as the environment. Copilot agent and `claude-code-action`. Services come
   from `services:` and the runner's Docker.
6. A remote daemon, or a hardened nested daemon. Testcontainers Cloud (remote); Sysbox,
   OpenHands Enterprise (user-namespace nested daemon on kernel 6.3+); Coder offers both
   Sysbox and privileged sidecars.

## Lessons for Denrei

1. The products that run compose and Testcontainers well all give the agent a real daemon
   it owns: a VM or microVM with Docker inside. Docker Sandboxes matches this; Docker's own
   blog shows a Testcontainers plus Postgres run inside one. Prefer it as the default
   driver when the host has KVM.
2. Docker plus Sysbox is the fallback when there is no KVM. It gives a nested daemon
   without `--privileged` or the host socket, but it shares the host kernel, so it is
   weaker isolation than a microVM. Never mount the host `docker.sock`; OpenHands and Coder
   both treat that and privileged mode as the unsafe options.
3. A sandbox that blocks nested Docker (OpenShell, per the brief) cannot run compose or
   Testcontainers tests. Do not hide this. Detect it and tell the agent and the user that
   those tests are unavailable, or route them to a remote daemon.
4. A remote daemon (Testcontainers Cloud or a user-run Docker host over `DOCKER_HOST`) is
   the escape hatch for restricted sandboxes. It needs an account and token, so make it
   opt-in per project.
5. Support a native-services profile as well: Postgres and Redis installed in the image and
   started per session. Claude Code web ships exactly this, and it works where nested
   Docker does not.
6. Copy the setup-then-snapshot model for speed. Run a project setup step once (install
   dependencies, `docker compose pull`), snapshot or reuse the sandbox image, and start
   services on each session. Document that processes do not survive a snapshot.
7. Devcontainer support has strong precedent (Codespaces, Ona, Factory, and Codex users
   asking for it). Read `devcontainer.json` as an input: the image or Dockerfile, features
   and `postCreateCommand` become the setup script. Treat the `docker-in-docker` feature as
   a request for a nested daemon, which the driver either grants or refuses with a clear
   message. Do not promise full spec coverage.
8. Keep setup and agent network access separate. Codex and Claude Code web both allow
   internet for installs and restrict it during agent work. Denrei's sandbox policy should
   do the same, with an allowlist that includes the container registries tests pull from.
9. Tell the agent what the sandbox can do (Docker yes or no, services running or not) in the session prompt. Set `DOCKER_HOST`, `TESTCONTAINERS_HOST_OVERRIDE` and same-path source mounts in the driver, not per project.

## Open questions

  cloud VM)? The pages I read do not state platform requirements beyond "supported
  hardware".
- Does Sysbox work on Denrei's target kernels and distros, and how does Ryuk behave under it?
- What does NVIDIA OpenShell actually block, and is a remote daemon reachable from it?
- Devin Compose fields, Amp, DevPod and Ona isolation details.

# Official and well-maintained agent images for the Denrei runner

Researched 2026-12-14, primary sources. "Measured" = run on linux/amd64 here. "Unverified" = not confirmed.

Goal: run `docker run -i --init --rm <image>` with no TTY, speak ACP over stdio with Claude Code
(through `@agentclientprotocol/claude-agent-acp`) or Codex (through `codex-acp`), as a non-root user,
and let the owner pick an agent version by image tag.

## Summary

Only Docker ships versioned agent images (`sbx/claude:<claude ver>`, `sbx/codex:<codex ver>`), but they have no Node and no
adapter. Anthropic, OpenAI and the ACP org ship no usable image. Both adapters bundle their agent CLI, so a thin image on
`node:22-slim` with a pinned adapter is enough.

## 1. Anthropic

### Docker Hub and ghcr.io

- Docker Hub namespace `anthropic` lists zero repositories (https://hub.docker.com/v2/repositories/anthropic/).
- Anonymous pull of `ghcr.io/anthropics/claude-code:latest` returns 404 (checked through the ghcr token and manifest API,
  https://ghcr.io/v2/anthropics/claude-code/manifests/latest). The devcontainer docs never name a published image.
  Conclusion: no public official Claude Code image.

### Reference devcontainer (`anthropics/claude-code/.devcontainer`)

- Files: `Dockerfile`, `devcontainer.json`, `init-firewall.sh`
  (https://github.com/anthropics/claude-code/tree/main/.devcontainer).
- Dockerfile starts `FROM node:20`, has `ARG CLAUDE_CODE_VERSION=latest`, runs `npm install -g @anthropic-ai/claude-code@${CLAUDE_CODE_VERSION}`,
  and ends as `USER node` (https://raw.githubusercontent.com/anthropics/claude-code/main/.devcontainer/Dockerfile).
- It adds git, zsh, fzf, gh, iptables, ipset, jq, vim, git-delta, and a sudoers entry for the firewall script.
- Anthropic calls it "a working example rather than a maintained base image"
  (https://code.claude.com/docs/en/devcontainer).
- Not usable as is: it is a build recipe, not a published image. Node 20 is below the adapter's `engines.node >=22`
  (https://registry.npmjs.org/@agentclientprotocol/claude-agent-acp/latest). The firewall needs `NET_ADMIN` and `NET_RAW`.

### Devcontainer feature `ghcr.io/anthropics/devcontainer-features/claude-code`

- It is an install script, not an image. `devcontainer-feature.json` has `"options": {}`, so it takes no version
  (https://raw.githubusercontent.com/anthropics/devcontainer-features/main/src/claude-code/devcontainer-feature.json).
- The `:1.0` tag pins the script, not Claude. The docs say it always installs the latest release and that Claude
  auto-updates by default. For a pinned CLI, Anthropic says to run `npm install -g @anthropic-ai/claude-code@X.Y.Z`
  in a Dockerfile and set `DISABLE_AUTOUPDATER=1` (https://code.claude.com/docs/en/devcontainer).
- Anthropic's own words on permissive mode: "The CLI rejects this flag when launched as root"
  (https://code.claude.com/docs/en/devcontainer). That confirms the non-root rule.

### Claude Code package

- `@anthropic-ai/claude-code` 2.1.346, `bin: claude`, license "SEE LICENSE IN README.md" (not an OSS license)
  (https://registry.npmjs.org/@anthropic-ai/claude-code/latest).

## 2. Docker

Docker ships two families. Both are on Docker Hub. Neither contains an ACP adapter.

### 2a. `docker/sandbox-templates` (older, Ubuntu)

- Tags: `claude-code`, `claude-code-minimal`, `codex`, `copilot`, `gemini`, `opencode`, `kiro` and others, plus `-docker`
  and `-nightly` variants (https://hub.docker.com/v2/repositories/docker/sandbox-templates/tags?page_size=100).
- Version tags such as `claude-code-0.10.0` are the template release, not the agent version. They do not map to
  "claude 2.1.4". Agent version in the image: unverified.
- Docker's docs say these are "older Ubuntu-based images, separate from the built-in kits", and that only some variants
  (`claude-code`, `claude-code-minimal`, `gemini`, `-docker` forms) are still rebuilt
  (https://docs.docker.com/ai/sandboxes/customize/author/base-images.md).
  The stable `claude-code` tag was last pushed 2026-10-21, `claude-code-nightly` 2026-11-30, `codex` 2026-10-28.
- Config of `claude-code` (read from the registry config blob): user `agent`, entrypoint `tini --`, cmd
  `claude --dangerously-skip-permissions`, workdir `/home/agent/workspace`, base label `ubuntu:questing`
  (https://registry-1.docker.io/v2/docker/sandbox-templates/manifests/claude-code). `codex`: cmd `codex`, base `ubuntu:26.04`.
- Docs: non-root `agent` user with sudo; most variants include git, Docker CLI, Node.js, Python, Go, Java; `claude-code-minimal`
  has no Node, Python, Go or Java.
- Size (compressed, Docker Hub API): claude-code 774 MB, claude-code-minimal 342 MB, codex 797 MB. amd64 and arm64.
- UID of `agent`: unverified. License: unverified (the Hub page has no license field).
- Fit: entrypoint is `tini`, so `docker run -i image <cmd>` works, and `--init` is redundant. The full `claude-code` variant has Node,
  so `npx` is possible. The tag does not pin the agent, so this family cannot do "switch to 2.1.4".

### 2b. `docker.io/sbx/*` (current, Debian Hardened Images, "kits")

- Docker's docs: built-in agent names resolve to Debian-based kits at `docker.io/sbx/<NAME>:latest`
  (https://docs.docker.com/ai/sandboxes/customize/author/base-images.md).
- `sbx/claude`: tags equal the Claude Code version (`2.1.346`, `2.1.341`, `2.1.340` ...), rebuilt almost daily
  (https://hub.docker.com/v2/repositories/sbx/claude/tags). Description: "Anthropic Claude Code agent on Docker Hardened Images".
- `sbx/codex`: tags equal the Codex CLI version (`0.177.4`, `0.177.3`, `0.175.0` ...)
  (https://hub.docker.com/v2/repositories/sbx/codex/tags).
- This is the only official family where a version maps to a tag. Pull counts: 1.47M (claude), 541k (codex).
- Config (registry config blob): `sbx/claude:2.1.346` user `1000`, entrypoint `claude`, cmd `--dangerously-skip-permissions`,
  workdir `/home/agent/workspace`, `HOME=/home/agent`, base `dhi.io/debian-base:trixie`, label `dhi.version=2.1.346`.
  `sbx/codex:0.177.4` user `1000`, entrypoint `codex`, cmd `--dangerously-bypass-approvals-and-sandbox`, `CODEX_HOME=/home/agent/.codex`.
- Measured by running them: Debian (DHI), uid=1000(agent) in groups sudo and docker, `git`, `rg`, `jq` and `python3` present,
  no `node`, `npm`, `npx` or `go` on PATH. `claude --version` printed `2.1.346 (Claude Code)`. Claude lives at
  `/home/agent/.local/share/claude/versions/2.1.346`. Codex is a musl standalone binary under `/home/agent/.codex/packages/standalone/`.
- Maintainer: Docker. Cadence: new tag within days of each agent release (both latest tags pushed 2026-12-14).
- License: unverified. The labels say `com.docker.dhi.entitlement=public`; the Hub page does not state a license.
- Entry point override: works, since the entrypoint is only `claude` or `codex`. `--entrypoint` replaces it.
- Caveat: these are built for the `sbx` tool. Kit behavior (network proxy, secrets, hooks) lives in a descriptor that a plain
  `docker run` ignores (https://hub.docker.com/r/sbx/claude). `docker run -i` itself works; I ran the images that way.

### 2c. Docker's ACP overlays

- `sbx/claude-acp`: "ACP adapter overlay for Claude Code. Requires the claude-mixin kit." Tags equal the adapter version
  (`0.117.1`, `0.116.0` ...), 40 MB, no entrypoint, no cmd (https://hub.docker.com/v2/repositories/sbx/claude-acp/tags).
  Its page says the adapter "uses the composed Claude Code agent" and needs no runtime package download, and that it runs as
  `sbx exec -i <sandbox> claude-agent-acp` (https://hub.docker.com/r/sbx/claude-acp).
- `sbx/codex-acp`: overlay with `CODEX_PATH=/usr/local/bin/codex`; tags `2.13.0` and older
  (https://hub.docker.com/v2/repositories/sbx/codex-acp/tags). Note Docker's tag 2.13.0 lags npm 2.15.0.

## 3. OpenAI

- No Codex image. Docker Hub namespace `openai` has only `retro-build`, last updated 2020
  (https://hub.docker.com/v2/repositories/openai/). `ghcr.io/openai/codex` returns 404.
  `openai/codex` has `codex-cli/` with `bin`, `scripts`, `tests`, and no Dockerfile
  (https://github.com/openai/codex/tree/main/codex-cli).
- Codex package: `@openai/codex` 0.177.4, Apache-2.0, engines node >=16 (https://registry.npmjs.org/@openai/codex/latest).
  Latest release tag `rust-v0.177.4`, 2026-12-12 (https://github.com/openai/codex/releases).
- `ghcr.io/openai/codex-universal` (https://github.com/openai/codex-universal):
  - Tags: `latest`, and git SHA tags like `amd64-<sha>` (77 tags, ghcr tag list). No agent-version tags.
  - `FROM ubuntu:24.04`, `ENV HOME=/root`, no `USER` line, so root (config blob has `user: null`), entrypoint `/opt/entrypoint.sh`.
  - Size: about 10.9 GB of layers (sum of layer sizes in the amd64 manifest). amd64 and arm64.
  - Installs build tools, pyenv, mise runtimes (Node, Python, Rust, Go, Swift, Ruby, PHP, Java), bun, bazel, Erlang, Elixir
    (https://raw.githubusercontent.com/openai/codex-universal/main/Dockerfile). No Codex CLI is installed;
    the README calls it a "base docker image used in Codex environments".
  - Last push 2026-05-02. License: unverified (GitHub reports none; the repo has a `LICENSES` folder).
  - Verdict: wrong tool. Root, huge, no agent, no adapter.

## 4. Zed and the ACP organization

### `@agentclientprotocol/claude-agent-acp` (formerly `@zed-industries/claude-code-acp`)

- npm 0.117.1, published 2026-12-11 by GitHub Actions with SLSA provenance, Apache-2.0, bin `claude-agent-acp`, `engines.node >=22`
  (https://registry.npmjs.org/@agentclientprotocol/claude-agent-acp/latest).
- Depends on `@anthropic-ai/claude-agent-sdk` 0.3.341, whose `claudeCodeVersion` is 2.1.341 and which ships the native `claude`
  binary as a platform optional dependency (https://registry.npmjs.org/@anthropic-ai/claude-agent-sdk/0.3.341).
  Measured: `npx` placed `claude-agent-sdk-linux-x64` in the cache. So the adapter version fixes the Claude version unless you
  set `CLAUDE_CODE_EXECUTABLE`.
- The README says a CLI named by `CLAUDE_CODE_EXECUTABLE` must be 2.1.328 or newer
  (https://github.com/agentclientprotocol/claude-agent-acp#standalone-executables).
- Binary releases: each release attaches `claude-agent-acp-linux-{x64,arm64}{,-musl}.tar.gz`, `darwin`, `windows`
  (https://github.com/agentclientprotocol/claude-agent-acp/releases/latest). Each holds `claude-agent-acp` and `claude`, no Node needed.
  Linux archives are about 200 MB each. Preview builds publish on every push to main; releases come from release-please
  (https://raw.githubusercontent.com/agentclientprotocol/claude-agent-acp/main/docs/RELEASES.md).
- No Dockerfile in the repo root, and no image published (repo listing, workflows are `binaries`, `ci`, `npm-build`, `publish`).

### Codex adapter

- `@zed-industries/codex-acp` 0.16.0 is deprecated: "This package has been replaced by @agentclientprotocol/codex-acp"
  (https://registry.npmjs.org/@zed-industries/codex-acp/latest). The repo moved to `agentclientprotocol/codex-acp`.
- `@agentclientprotocol/codex-acp` 2.15.0 (2026-12-14), Apache-2.0, bin `codex-acp`, depends on `@openai/codex ^0.177.4`
  (a range, so the bundled Codex floats unless you pin it), `engines` not declared
  (https://registry.npmjs.org/@agentclientprotocol/codex-acp/latest). Node version needed: unverified.
- README: `npx -y @agentclientprotocol/codex-acp`; set `CODEX_PATH` to use another Codex binary; auth by `CODEX_API_KEY` or
  `OPENAI_API_KEY` (https://github.com/agentclientprotocol/codex-acp#installation).
- Binaries: the old zed repo has `codex-acp-0.16.0-<target>.tar.gz` for linux gnu and musl, x64 and arm64, about 75 MB
  (https://github.com/zed-industries/codex-acp/releases/latest). The new repo's latest release 2.15.0 has zero assets
  (https://api.github.com/repos/agentclientprotocol/codex-acp/releases/latest), though `readme-dev.md` describes zip archives.
  Whether the new repo will publish binaries: unverified.
- No image from either org.

## 5. Community images

Only Docker's `sbx` kits turned up. Hub repos such as `ab0tcom/acp` and `mcavage/marsh-claude` were not assessed
(unknown maintainers). No widely used community image with an ACP adapter was found; that is "not found", not "absent".

## Comparison

| Image | Agent pinned by tag | User | Node | Adapter | Size (compressed) | Fits `docker run -i` |
| --- | --- | --- | --- | --- | --- | --- |
| `sbx/claude:<ver>` | yes, Claude version | uid 1000 | no | no | 355 MB | yes |
| `sbx/codex:<ver>` | yes, Codex version | uid 1000 | no | no | 395 MB | yes |
| `docker/sandbox-templates:claude-code` | no | `agent` | yes (full) | no | 774 MB | yes |
| `docker/sandbox-templates:claude-code-minimal` | no | `agent` | no | no | 342 MB | yes |
| `ghcr.io/openai/codex-universal` | no (SHA tags) | root | via mise | no | about 10.9 GB | yes, but root |
| Node official image (`node:22-slim`) | Node version | `node` uid 1000 (unverified) | yes | no | small | yes |

## Q1. Official image unchanged, with `npx -y <adapter>@<version>` at start?

Short answer: only on an image that has Node, and it is the wrong cost.

- `sbx/claude` and `sbx/codex` have no Node and no `npx` (measured). Unchanged use is impossible.
- `docker/sandbox-templates:claude-code` has Node but no agent-version tag, and is stale (stable tag from 2026-10-21).
- Measured on `node:22-slim`, uid 1000, `npx -y @agentclientprotocol/claude-agent-acp@0.117.1` with an empty cache:
  16.6 s to first exit, 366 MB in the npx cache (556 MB in `~/.npm`). With a warm cache: 2.9 s.
  `--rm` throws the cache away, so every session pays the cold cost unless you mount a cache volume.
- Verdict: fine for a prototype, wrong for a product; the 16 s lands on the first prompt.
- Network at every start: registry.npmjs.org must be reachable; it fails offline.
- Supply chain: a pinned exact version is fixed content, and npm records provenance for both adapters. But `npx` does not
  check provenance by default, and the Codex adapter's `@openai/codex ^0.177.4` range floats at run time.

## Q2. Thin image of ours

A thin image is the smallest sound option. The adapter bundles the agent, so the base only needs Node 22 and a non-root user.
The Dockerfiles below are untested; only the npm calls match what I measured.

Claude (adapter pins Claude 2.1.341 through the SDK):

    FROM node:22-slim
    ARG CLAUDE_AGENT_ACP_VERSION
    RUN npm install -g @agentclientprotocol/claude-agent-acp@${CLAUDE_AGENT_ACP_VERSION}
    USER node
    ENTRYPOINT ["claude-agent-acp"]

To pick the Claude version apart from the adapter, add
`ARG CLAUDE_CODE_VERSION`, `RUN npm install -g @anthropic-ai/claude-code@${CLAUDE_CODE_VERSION}` and
`ENV CLAUDE_CODE_EXECUTABLE=/usr/local/bin/claude` (must be 2.1.328 or newer). Add `ENV DISABLE_AUTOUPDATER=1`
(https://code.claude.com/docs/en/devcontainer).

Codex:

    FROM node:22-slim
    ARG CODEX_ACP_VERSION
    ARG CODEX_VERSION
    RUN npm install -g @agentclientprotocol/codex-acp@${CODEX_ACP_VERSION} @openai/codex@${CODEX_VERSION}
    ENV CODEX_PATH=/usr/local/bin/codex
    USER node
    ENTRYPOINT ["codex-acp"]

`CODEX_PATH` is documented in the codex-acp README. Whether `npm -g` puts `@openai/codex` at `/usr/local/bin/codex` on this
base: unverified, check it in the first build.

For a fuller toolchain (git, python, rg), a Docker `sbx/<agent>:<version>` image could be the base, but it has no Node, so
the adapter would need a multi-stage copy. Untested, and it ties us to Docker's image lifecycle.

## Q3. Version to tag mapping

| Option | "claude 2.1.3 to 2.1.4" | "switch to codex" |
| --- | --- | --- |
| `docker/sandbox-templates` plus `npx` | no mapping, tag is the template version | tag `codex`, no version |
| Thin image on `node:22-slim` | build per adapter version, tag `claude-acp:0.117.1` (Claude 2.1.341 inside, from the SDK pin) | tag `codex-acp:2.15.0-codex0.177.4` |

Users think in Claude and Codex versions, but the adapter pins Claude through the SDK. Settings should store an image reference
(`name:tag`), with a table that shows the agent version inside each tag (read it from an OCI label we set at build time).

## Recommendation

1. Do not depend on any vendor image as is: none has an ACP adapter plus Node plus a version tag. Do not use `codex-universal`
   (root, 10.9 GB, no Codex) or the Anthropic devcontainer (build recipe, Node 20, firewall caps).
2. Publish a thin Denrei image per agent, `FROM node:22-slim` (Docker Official Image), with the adapter installed at build time
   and `USER node` (uid 1000). Run it with `docker run -i --init --rm` and no network fetch at start.
3. Tag `<agent version>-acp<adapter version>`, and set OCI labels (`agent.version`, `adapter.version`) so Settings can list and
   switch versions. Rebuild on each adapter release; both adapters ship almost daily.
4. Pin both packages exactly in the Dockerfile. For Codex also install `@openai/codex@<exact>` and set `CODEX_PATH`, because the adapter's
   dependency is a range. For Claude, add `CLAUDE_CODE_EXECUTABLE` only if the owner needs Claude and adapter versions to move separately.
5. Set `DISABLE_AUTOUPDATER=1` and pass `ANTHROPIC_API_KEY`, `CLAUDE_CODE_OAUTH_TOKEN` and `OPENAI_API_KEY` as env at run time only.
6. Ship amd64 and arm64 (the base and both adapters support both). Build with `docker buildx` in CI.
7. If sessions need a developer toolchain, consider a Docker `sbx/<agent>:<version>` base later, after confirming its license.
8. Keep `npx -y` only as a dev fallback, with a cache volume.

## Open questions

- License terms for `docker/sandbox-templates` and the `sbx/*` images (Hub pages state none). Can Denrei redistribute images derived from them?
- Layout of `sbx/claude-acp` and `sbx/codex-acp`: can their files be copied out and run without `sbx`?
- Will `agentclientprotocol/codex-acp` publish binary archives (its latest release has none)?
- Minimum Node version for `@agentclientprotocol/codex-acp` (no `engines` field).

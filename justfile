# Denrei task runner. Every workflow starts here: never call cargo or pnpm directly,
# add or fix a recipe instead. A recipe body is one command; anything with a pipe, `&&`,
# a loop or a branch goes in scripts/<recipe>.sh, called with "$@".

set shell := ["bash", "-euo", "pipefail", "-c"]
set positional-arguments

[doc("List recipes")]
@default:
    just --list --unsorted

# ---------------------------------------------------------------------------- #
#                                     SETUP                                    #
# ---------------------------------------------------------------------------- #

[group("setup")]
[doc("Install the agent skills in apm.yml and .apm/skills into .claude/skills and .agents/skills")]
install-skills *args:
    uvx --from apm-cli==0.40.2 apm install {{args}}

[group("setup")]
[doc("Index a repository into the codebase-memory MCP graph; default this one, e.g. just index ../tasktracker")]
index repo=justfile_directory():
    codebase-memory-mcp cli --quiet index_repository --repo-path "{{ repo }}"

[group("setup")]
[doc("Create .env from .env.example with a fresh APP_KEY")]
env:
    cargo run --quiet -- key:generate

# ---------------------------------------------------------------------------- #
#                                    SERVER                                    #
# ---------------------------------------------------------------------------- #

[group("server")]
[doc("Start the local Postgres on 127.0.0.1:55432")]
db:
    docker compose up --detach --wait postgres

[group("server")]
[doc("Run the database migrations")]
migrate:
    cargo run --quiet -- migrate

[group("server")]
[doc("Server, queue worker, scheduler and Vite with hot reload; open http://localhost:5173")]
dev:
    scripts/dev.sh

[group("server")]
[doc("Build the single release binary, with the UI embedded, into target/release/denrei")]
build-release: ui-build
    cargo build --release

[group("server")]
[doc("Run the server on :8040; arguments pass through as a console command, e.g. just run route:list")]
run *args:
    cargo run -- "$@"

[group("server")]
[doc("Run the agent runner; arguments pass through, e.g. just runner run --workspace ~/denrei-work --sandbox docker --env CLAUDE_CODE_OAUTH_TOKEN -- denrei-agent-claude:0.117.1")]
runner *args:
    cargo run --quiet -p denrei-runner -- "$@"

[group("server")]
[doc("Build an agent image from images/<agent>, e.g. just agent-image claude 0.117.1")]
agent-image agent version:
    docker build --build-arg ADAPTER_VERSION="$2" --tag "denrei-agent-$1:$2" "images/$1"

# ---------------------------------------------------------------------------- #
#                                    VERIFY                                    #
# ---------------------------------------------------------------------------- #

[group("verify")]
[doc("Everything CI runs: UI build, format check, types, lint, tests, for Rust and the UI")]
verify: ui-build fmt-check check lint test ui-lint ui-typecheck

[group("verify")]
[doc("Format Rust and the UI in place")]
fmt: ui-fmt
    cargo fmt --all

[group("verify")]
[doc("Fail if anything is unformatted")]
fmt-check:
    cargo fmt --all --check

[group("verify")]
[doc("Type-check every Rust target")]
check:
    cargo check --workspace --all-targets --all-features

[group("verify")]
[doc("Clippy, warnings are errors")]
lint:
    cargo clippy --workspace --all-targets --all-features -- -D warnings

[group("verify")]
[doc("Rust tests; arguments pass through, e.g. just test issues::")]
test *args:
    cargo test --workspace "$@"

[group("verify")]
[doc("Known vulnerabilities in Rust and npm dependencies; needs the network, so verify leaves it out")]
audit:
    scripts/audit.sh

# ---------------------------------------------------------------------------- #
#                                      UI                                      #
# ---------------------------------------------------------------------------- #

[group("ui")]
[doc("Install the UI's dependencies")]
ui-install:
    pnpm install

[group("ui")]
[doc("Add npm packages at exact versions, e.g. just ui-dep @tanstack/react-query@5.108.4")]
ui-dep +args:
    pnpm --dir ui add --save-exact "$@"

[group("ui")]
[doc("Add npm packages at exact versions to a workspace package, e.g. just package-dep @denrei/editor @tiptap/core@3.35.1")]
package-dep package +args:
    pnpm --filter "$1" add --save-exact "${@:2}"

[group("ui")]
[doc("Vite dev server alone on :5173, proxying /api to the server on :8040; it also regenerates the route tree")]
ui-dev:
    pnpm --dir ui dev

[group("ui")]
[doc("Build the UI into ui/dist")]
ui-build:
    pnpm --dir ui build

[group("ui")]
[doc("Biome lint and format check; flags pass through, e.g. just ui-lint --write")]
ui-lint *args:
    pnpm --dir ui exec biome check --config-path=.. --max-diagnostics=none ../ui ../packages "$@"

[group("ui")]
[doc("Format the UI in place")]
ui-fmt:
    pnpm --dir ui exec biome check --config-path=.. --write ../ui ../packages

[group("ui")]
[doc("TypeScript type check")]
ui-typecheck:
    pnpm --dir ui typecheck

[group("ui")]
[doc("Storybook on :6006; e.g. just storybook --host $(tailscale ip -4)")]
storybook *args:
    pnpm --dir ui storybook "$@"

[group("ui")]
[doc("Build the static Storybook into ui/storybook-static")]
storybook-build:
    pnpm --dir ui build-storybook

[group("ui")]
[doc("Storybook CLI, for the commands the Storybook skills name, e.g. just storybook-cli skills write-stories")]
storybook-cli +args:
    pnpm --dir ui exec storybook "$@"

[group("ui")]
[doc("Add shadcn components, e.g. just ui-add dialog")]
ui-add +args:
    pnpm --dir packages/kit exec shadcn add "$@"

# ---------------------------------------------------------------------------- #
#                                    DEPLOY                                    #
# ---------------------------------------------------------------------------- #

[group("deploy")]
[doc("Build, deploy to https://dev.denrei.dev on Uncloud and migrate. Reads secrets from .env.dev")]
release-dev *args:
    scripts/deploy-dev.sh "$@"

alias deploy-dev := release-dev

[group("deploy")]
[doc("Deploy the committed HEAD to https://denrei.dev on Uncloud. Reads secrets from deploy/secrets/prod.env.enc with sops")]
deploy-prod *args:
    scripts/deploy-prod.sh "$@"

[group("deploy")]
[doc("Fetch origin/main and deploy that commit to https://denrei.dev")]
release *args:
    scripts/deploy-prod.sh --from-main "$@"

[group("deploy")]
[doc("Build the Linux runner for this CPU from origin/main and publish it to GitHub Releases")]
release-runners:
    scripts/release-runners.sh

[group("deploy")]
[doc("Build and push the Claude and Codex Linux images to GHCR using their adapter versions")]
[arg("claude", pattern='[0-9]+\.[0-9]+\.[0-9]+')]
[arg("codex", pattern='[0-9]+\.[0-9]+\.[0-9]+')]
release-runners-images claude="0.117.1" codex="2.15.0": (_release-image "claude" claude) (_release-image "codex" codex)

_release-image agent version:
    docker buildx build --push --build-arg ADAPTER_VERSION="$2" --tag "ghcr.io/alex-oleshkevich/denrei-agent-$1:$2" "images/$1"

[group("deploy")]
[doc("Run Terraform on the DNS and zone settings in deploy/terraform: just infra plan")]
infra *args:
    terraform -chdir=deploy/terraform "$@"

[group("deploy")]
[doc("Run the pinned Hugo on the marketing site: just marketing server --bind 0.0.0.0")]
marketing *args:
    docker run --rm -u "$(id -u):$(id -g)" -v "{{justfile_directory()}}/marketing:/project" -p 1313:1313 ghcr.io/gohugoio/hugo:v0.172.0 "$@"

[group("deploy")]
[doc("Show the dev.denrei.dev logs. Extra words are uc logs flags: just dev-logs --follow")]
dev-logs *args:
    scripts/dev-logs.sh "$@"

# ---------------------------------------------------------------------------- #
#                                    BEADS                                     #
# ---------------------------------------------------------------------------- #

[group("beads")]
[doc("Import the open beads into a Denrei project; a dry run unless --apply, e.g. just import-beads DEN --apply")]
import-beads *args:
    scripts/import-beads.sh "$@"

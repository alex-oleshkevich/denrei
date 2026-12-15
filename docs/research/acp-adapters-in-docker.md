# ACP adapters in Docker: spike results (DEN-355)

Run 2026-12-14 on linux/amd64 (Docker Engine, host `docker0` gateway `172.17.0.1`). "Measured" = seen in the probe's
`steps.jsonl`, `mcp.log` or `stderr.log`. "Unverified" = not run or not shown. The probe is deleted; its traffic is kept in
`runner/tests/fixtures/claude.jsonl` and `codex.jsonl`.

## Summary

- Crate `agent-client-protocol` 5.7.0 with feature `process` drives both adapters over `docker run -i`. Use 5.7.0.
- Claude Code works end to end as uid 1234 (no passwd entry): initialize, `session/new`, `session/set_mode`, a prompt with
  an image, cancel, `session/resume`, `session/load`, `session/set_config_option`.
- **Blocker for the MCP answer:** a container on this machine cannot reach the host at `172.17.0.1` because `ufw` is
  active. The HTTP `mcpServers` entry is accepted, but the adapter cannot connect to it, so `Authorization` header delivery
  is unverified. The owner decides on a firewall rule for `docker0`.
- **Blocker for Codex:** this machine has no Codex credential. Codex stops after `initialize`, `session/new` auth error and
  `authenticate`. Its prompt, update kinds, cancel, resume and load are unverified.
- Not run: macOS (no Mac available).

## Setup

- Images: `denrei-agent-claude:0.117.1` (adapter 0.117.1, `@anthropic-ai/claude-agent-sdk` 0.3.341) and
  `denrei-agent-codex:2.15.0` (adapter 2.15.0, `@openai/codex` 0.177.4). Both on `node:22-slim`, Node v22.24.0.
- Flags: `run -i --init --rm --user 1234:1234 --cpus 2 --memory 4g --pids-limit 1024 --cap-drop ALL
  --security-opt no-new-privileges --add-host host.docker.internal:host-gateway -v <work>:/work -v <home volume>:/home/agent
  -e HOME=/home/agent -w /work`.
- Claude credential: an OAuth token passed as `-e CLAUDE_CODE_OAUTH_TOKEN`. Codex: none.
- Image size: Claude 1.02 GB on disk (285 MB compressed), Codex 1.08 GB (290 MB).
- Time from `docker run` to the `initialize` reply: Claude 1.6 to 3.8 s, Codex 0.8 to 2.4 s (against 16.6 s for a cold `npx`).

## Answers

### Q1. Does the crate work as the runner's ACP client?

Yes. Version 5.7.0 exists and `AcpAgent` with `with_debug` ran every call below. `with_debug` gave every stdin, stdout and
stderr line, so it captured the fixtures. Dropping the connection sends `SIGKILL` to the docker CLI only (see Container
behavior).

### Q2. HTTP `mcpServers` with `Authorization`, and `host.docker.internal`

- Both adapters advertise `mcpCapabilities.http: true` in `initialize`. Claude also `sse: true`; Codex `sse: false` and
  `acp: true`.
- Claude accepted the entry (`session_new` ok) and tried to connect: its reply says the `denrei` MCP server failed to start
  with `CONNECT_TIMEOUT after 30000ms`. `mcp.log` is empty. Unverified: whether the header arrives.
- Reachability, Linux: `host.docker.internal` resolves to `172.17.0.1` (`--add-host ...:host-gateway`). A node container
  fetching `http://host.docker.internal:18999/` from a server bound to `172.17.0.1` times out (`UND_ERR_CONNECT_TIMEOUT`);
  the same fetch from the host returns 200. `ufw` is active, which is the likely cause (`iptables` is not readable without
  root, so unverified). The server must bind to `172.17.0.1` (127.0.0.1 is unreachable from a container), and the firewall
  must accept `docker0` to that port.
- An unreachable MCP server delays the first turn by the 30 s connect timeout (`prompt` 35 s, `resume_context` 30 s).
- macOS (Docker Desktop): not run.
- No adapter refused HTTP, so no stdio shim is needed on the evidence so far. Codex is unverified.

### Q3. Permission requests in permissive mode

- Claude: `session/set_mode` with `modeId: "bypassPermissions"` (step `permissive`). After it, the prompt ran `git status`
  and wrote `/work/probe.txt` with no `session/request_permission` (none in the fixture).
- The question "Keep or Delete" arrived as plain `agent_message_chunk` text. Claude did not send a question tool call or a
  request.
- Codex: `session/new` lists `mode` with `read-only`, `workspace-write`, `agent`, `agent-full-access`; `agent-full-access`
  is "Unrestricted access". Not set and not tested with a prompt.
- Claude starts in mode `auto`. A new session must be set to `bypassPermissions` before the first prompt.

### Q4. `session/update` kinds and stable ids

Claude sent, with the fields seen:

| Kind | Stable id |
|---|---|
| `agent_message_chunk`, `user_message_chunk` | `messageId` (59 of 61 agent chunks; the two without it carry `_meta.claudeCode.kind: "mcpServerStatus"`) |
| `tool_call`, `tool_call_update` | `toolCallId` (`toolu_...`); a call arrives first with empty `rawInput`, then again with the input |
| `usage_update` | none; `used`, `size`, `cost{amount,currency}`, `_meta._claude/model`, `_meta._claude/rateLimit` |
| `available_commands_update`, `config_option_update`, `session_info_update`, `current_mode_update` | none |

Also sent as notifications: `auth/status_update`, `_auth/status_update`, `quota/status_update`.
Not seen (needs a longer or different run): `agent_thought_chunk`, `plan`, any `session/request_permission`.
Codex sent only `auth/status_update` and `_auth/status_update` before the auth stop; its update kinds are unverified.

### Q5. Resume and load across a container restart

Yes for Claude, with only the home volume kept (same `/work` path, same `-w /work`).

- `docker kill` of the first container, then a new container: `session/resume` ok, 0 updates replayed, the session mode
  stays `bypassPermissions` (step `restart_resume`).
- Third container: `session/load` ok, 14 updates replayed (6 `user_message_chunk`, 2 `agent_message_chunk`, 3 `tool_call`,
  3 `tool_call_update`), then the prompt "What file did you write earlier?" answered `probe.txt` (steps `restart_load`,
  `resume_context`). The home volume holds the transcript under `/home/agent/.claude/projects`.
- Unverified: a prompt after `resume` without a prior `load`; Codex (it lists `loadSession: true` and `resume`).

### Q6. Rate limit and usage

- Claude `_claude/rateLimit` (inside `usage_update._meta`): `status`, `rateLimitType: "seven_day"`, `resetsAt` (epoch
  seconds), `overageStatus`, `unifiedWindows.seven_day.utilization`. The one value seen was `0.23` in two runs. A single
  value cannot separate a fraction from a percent; the field is most likely a fraction (unverified).
- `quota/status_update` gives pools and meters with `status` and `resetsAt` (ISO time) but no number.
- Claude reports tokens in the prompt result `usage` (`inputTokens`, `outputTokens`, `cachedReadTokens`,
  `cachedWriteTokens`, `totalTokens`), per model in `_meta.quota.model_usage`, and `cost` in USD on `usage_update`.
- Codex: `initialize` has `quota: {}` and `session/new` lists the model option `gpt-6.3-astra` with 11 others and
  `reasoning_effort`, `fast-mode`, `collaboration_mode` options. Token usage, cost and rate limit: unverified.

### Q7. Non-root uid without a passwd entry

Neither adapter refused. Both ran as `--user 1234:1234` (`getent passwd 1234` is empty) and answered `initialize`. Claude
also ran a full session. The home volume takes mode 1777 from the image, so uid 1234 can write it.

## Container behavior

- **Binary-safe pipe (measured):** 6 MiB of `/dev/urandom` through `docker run -i --init --rm` with the hardened flags and
  `--entrypoint cat` came out with the same `sha256sum`, on both images.
- **Kill paths (measured, `--entrypoint sleep 600`):** `SIGTERM` to the docker CLI removed the container in 1.3 s.
  `SIGKILL` to the CLI left it running (still up after 40 s). So the runner must `docker kill` or `docker rm -f` by
  container name; a killed CLI is not enough.
- **Connection drop with a real adapter (measured):** dropping the connection during a Claude prompt (`abort`), with
  `SIGKILL` to the CLI, left the container gone after 0.6 s: the adapter exits when its stdin closes. Codex abort was
  measured only before `session/new` (gone after 0.03 s). `sleep` ignores stdin, which is why the kill test differs.
- **Image cap near 5 MiB (measured, Claude):** a valid 5,200,000-byte PNG (between 5,000,000 and 5,242,880) was accepted
  (`large_image`, `end_turn`, reply "Noise."). DEN-361's 5 MiB cap holds for Claude. Codex: unverified.
- **Wrong credential:** Claude accepts `session/new`, then the prompt fails with `-32000 Authentication required` and a
  message chunk "Failed to authenticate. API Error: 401 Invalid bearer token". Codex: `authenticate` with an invalid
  `OPENAI_API_KEY` and `session/new` succeed; the prompt fails the same way, with a chunk holding the OpenAI 401
  `invalid_api_key` text (key masked by the API). With no key, `session/new` answers `-32000` and `authenticate` answers
  `-32603` naming `CODEX_API_KEY` and `OPENAI_API_KEY`. In all cases the error is found at the prompt, not at `initialize`.
- **Claude adapter does not list `authMethods`** (empty); the token in the environment is enough. Codex lists `api-key` and
  `chat-gpt`.
- **Claude model and effort:** the `model` option lists `default`, `sonnet`, `fable`, `opus`, `haiku`; `effort` lists
  `default`, `low`, `medium`, `high`, `xhigh`, `max`. `session/set_config_option` accepted `model`, `effort`,
  `ultracode` and `mode` (all ok). The option list comes back in the response, and `mode` changes emit `current_mode_update`.

## Consequences for later issues

- **09 and 10 (runner Docker module):** kill the container by name; do not rely on a dropped CLI. Bind the MCP listener to
  `172.17.0.1` on Linux and document the `ufw` rule. Plan the 30 s MCP timeout.
- **11 (fake agent):** replay the fixtures. Missing kinds: `agent_thought_chunk`, `plan`, `session/request_permission`, and
  everything Codex sends after authentication.
- **13 (ACP client):** set `bypassPermissions` before the first prompt; read `messageId` and `toolCallId` as the run ids.
  Handle `-32000` at the prompt.
- **16 and 17 (resume):** `session/resume` restores the session and its mode with no replay; `session/load` replays the
  history. Keep the home volume and the same `/work` path.
- **Open before the batch closes:** a firewall rule for `docker0` and a rerun for the MCP header check; a Codex
  credential for the Codex half; a Mac for macOS.

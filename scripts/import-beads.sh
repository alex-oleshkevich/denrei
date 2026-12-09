#!/usr/bin/env bash
# Dry run unless --apply, which also needs DENREI_URL and DENREI_TOKEN.
set -euo pipefail

# Stateless MCP: every request carries its own client info, so there is no initialize call.
PROTOCOL_VERSION=2026-07-28
STATUS_OF='{"open":"Todo","blocked":"Todo","in_progress":"In Progress","deferred":"Backlog"}'
PRIORITY_OF='{"0":"urgent","1":"high","2":"medium","3":"low","4":"none"}'

EPIC_ARGS='{
  project: $project,
  title: .title,
  description: ([.description, "Imported from beads \(.id)."] | map(select(. != null and . != "")) | join("\n\n"))
}'

ISSUE_ARGS='
def section($heading; $text): if ($text // "") == "" then empty else "## \($heading)\n\n\($text)" end;
{
  project: $project,
  title: .title,
  type: (if .issue_type == "bug" then "bug" else "task" end),
  status: $statuses[.status],
  priority: (if .priority == null then "none" else $priorities[(.priority | tostring)] end),
  epic: (if $epic == "" then null else $epic end),
  description: ([
    .description,
    section("Design"; .design),
    section("Acceptance"; .acceptance_criteria),
    section("Notes"; .notes),
    (if (.spec_id // "") == "" then empty else "Spec: \(.spec_id)" end),
    $related[],
    "Beads type: \(.issue_type).",
    "Imported from beads \(.id)."
  ] | map(select(. != null and . != "")) | join("\n\n"))
}'

usage() {
  printf 'usage: import-beads.sh PROJECT [--apply]\n' >&2
  exit 2
}

mcp() {
  local tool=$1 arguments=$2 reply
  reply=$(jq -cn --arg tool "$tool" --argjson arguments "$arguments" --arg version "$PROTOCOL_VERSION" '{
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: {
      name: $tool,
      arguments: $arguments,
      _meta: {
        "io.modelcontextprotocol/protocolVersion": $version,
        "io.modelcontextprotocol/clientInfo": {name: "import-beads", version: "1.0.0"},
        "io.modelcontextprotocol/clientCapabilities": {}
      }
    }
  }' | curl --silent --show-error --fail-with-body \
    --config <(printf 'header = "Authorization: Bearer %s"\n' "$DENREI_TOKEN") \
    --header 'accept: application/json, text/event-stream' \
    --header 'content-type: application/json' \
    --header "mcp-protocol-version: $PROTOCOL_VERSION" \
    --header 'mcp-method: tools/call' \
    --data-binary @- "$DENREI_URL/mcp")

  if [[ $(jq -r '.result.isError // false' <<<"$reply") == true ]]; then
    jq -r '.result.content[0].text' <<<"$reply" >&2
    exit 1
  fi
  jq -c '.result.structuredContent' <<<"$reply"
}

run() {
  printf '%s %s\n' "$1" "$2"
  REPLY='{}'
  if [[ $apply == true ]]; then
    REPLY=$(mcp "$1" "$2")
  fi
}

[[ $# -ge 1 ]] || usage
project=$1
apply=false
[[ ${2:-} == --apply ]] && apply=true
[[ $# -le 2 && ($# -eq 1 || $apply == true) ]] || usage

bd=${BD:-bd}

if [[ $apply == true ]]; then
  : "${DENREI_URL:?set DENREI_URL to the server, e.g. https://dev.denrei.dev}"
  : "${DENREI_TOKEN:?set DENREI_TOKEN to a personal API key}"

  probe_args=$(jq -cn --arg project "$project" '{project: $project, limit: 1}')
  issue_page=$(mcp issue_list "$probe_args")
  memory_page=$(mcp memory_list "$probe_args")
  if [[ $(jq '.issues | length' <<<"$issue_page") != 0 || $(jq '.memories | length' <<<"$memory_page") != 0 ]]; then
    printf 'Project %s is not empty.\n' "$project" >&2
    exit 1
  fi
fi

beads=$("$bd" list --json --all)
imported=$(jq -c '[.[] | select(.status != "closed")]' <<<"$beads")
all_ids=$(jq -c '[.[].id]' <<<"$imported")
issue_ids=$(jq -c '[.[] | select(.issue_type != "epic") | .id]' <<<"$imported")
epic_titles=$(jq -c '[.[] | select(.issue_type == "epic") | {key: .id, value: .title}] | from_entries' <<<"$imported")
edges=$(jq -c '[.[].dependencies[]? | select(.type == "blocks" or .type == "related") | {issue_id, depends_on_id, type}]' <<<"$beads")
dropped=$(jq --argjson ids "$all_ids" '[.[] | select(((.issue_id | IN($ids[])) and (.depends_on_id | IN($ids[]))) | not)] | length' <<<"$edges")

declare -A epic_of=() key_of=()
epics=0
issues=0
relations=0
comments=0
agent_memories=0

while IFS= read -r bead; do
  id=$(jq -r '.id' <<<"$bead")
  run epic_create "$(jq -c --arg project "$project" "$EPIC_ARGS" <<<"$bead")"
  epic_of[$id]=$(jq -r --arg fallback "$id" '.epic.epic_id // $fallback' <<<"$REPLY")
  epics=$((epics + 1))
done < <(jq -c '.[] | select(.issue_type == "epic")' <<<"$imported")

while IFS= read -r bead; do
  id=$(jq -r '.id' <<<"$bead")
  parent=$(jq -r '.parent // ""' <<<"$bead")
  epic=""
  if [[ -n $parent ]]; then
    epic=${epic_of[$parent]:?"parent $parent of $id is not an imported epic"}
  fi
  related=$(jq -c --arg id "$id" --argjson titles "$epic_titles" '
    [.[]
      | select(.issue_id == $id or .depends_on_id == $id)
      | if .issue_id == $id then .depends_on_id else .issue_id end
      | $titles[.] // empty
      | "Related epic: \(.)."
    ] | unique' <<<"$edges")
  args=$(jq -c --arg project "$project" --arg epic "$epic" \
    --argjson statuses "$STATUS_OF" --argjson priorities "$PRIORITY_OF" --argjson related "$related" \
    "$ISSUE_ARGS" <<<"$bead")
  run issue_create "$args"
  key_of[$id]=$(jq -r --arg fallback "$id" '.issue.key // $fallback' <<<"$REPLY")
  issues=$((issues + 1))
done < <(jq -c '.[] | select(.issue_type != "epic")' <<<"$imported")

while IFS=$'\t' read -r from kind other; do
  run relation_add "$(jq -cn --arg key "${key_of[$from]}" --arg kind "$kind" --arg other "${key_of[$other]}" \
    '{key: $key, kind: $kind, other: $other}')"
  relations=$((relations + 1))
done < <(jq -r --argjson ids "$issue_ids" '
  unique_by(if .type == "related" then ([.issue_id, .depends_on_id] | sort) else [.issue_id, .depends_on_id, .type] end)
  | .[]
  | select((.issue_id | IN($ids[])) and (.depends_on_id | IN($ids[])))
  | [.issue_id, (if .type == "blocks" then "blocked_by" else "related" end), .depends_on_id]
  | @tsv' <<<"$edges")

while IFS= read -r id; do
  bead_comments=$("$bd" comments "$id" --json)
  while IFS= read -r comment; do
    run comment_create "$(jq -c --arg key "${key_of[$id]}" \
      '{key: $key, body: "\(.author), \(.created_at):\n\n\(.text)"}' <<<"$comment")"
    comments=$((comments + 1))
  done < <(jq -c '.[]' <<<"$bead_comments")
done < <(jq -r '.[] | select(.issue_type != "epic") | .id' <<<"$imported")

memories=$("$bd" memories --json)
while IFS= read -r memory; do
  run memory_record "$memory"
  agent_memories=$((agent_memories + 1))
done < <(jq -c --arg project "$project" \
  'to_entries[] | select(.key != "schema_version") | {project: $project, kind: "decision", text: "\(.key): \(.value)"}' \
  <<<"$memories")

summary="$epics epics, $issues issues, $relations relations, $comments comments, $agent_memories agent memories; $dropped links to closed beads dropped"
if [[ $apply == true ]]; then
  printf 'Imported into %s: %s.\n' "$project" "$summary"
else
  printf 'Dry run, nothing written: %s. Add --apply to write.\n' "$summary"
fi

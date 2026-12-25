# Plan and record a release

1. Find the release with `release_list {project: "ABC", version: "3.2"}`. The match ignores letter case and skips canceled and trashed releases. Take the `release_id` from the row. If you need a new release, use `release_create`. A script that retries a create must pass an explicit version. If that version already exists, look it up and confirm it is the intended release before continuing.
2. Put issues in the release with `issue_update {key: "ABC-12", release: "<release_id>", apps: ["Web"]}`. Omit `apps` to keep the issue's existing apps. Use `project_get {project: "ABC"}` to find app names and `issue_list {project: "ABC", release: "<release_id>"}` to review the plan.
3. Write user-facing Markdown with `release_update {release_id: "<release_id>", release_notes: "…"}`. Use `notes` for the team's plan. Read `release_get {release_id: "<release_id>"}` to review the issues and readiness reasons before releasing. Move the release on with `release_update {release_id: "<release_id>", status: "Code freeze"}`; `project_get` lists the names.
4. Report a live app version outside a release with `app_set_version {app_id: "<app_id>", version: "3.2"}`. Get the id from `app_list {project: "ABC"}`. Reporting the current version again changes nothing.
5. After the rollout succeeds, call `release_ship {release_id: "<release_id>"}` to mark the release as released and record the versions of its apps. The optional `released_on` is a date in `YYYY-MM-DD` format and defaults to today in UTC. Readiness is advisory. Repeating the call on a released release changes nothing.

## Record a release from CI

Create a personal API key with write access limited to the project. Store it as the CI secret `DENREI_API_KEY` and inject it into this step's environment. Denrei records the key's owner as the actor. Set `DENREI_URL` to your instance's base URL, `DENREI_WORKSPACE` to the workspace slug, `DENREI_PROJECT_ID` to the project UUID, and `RELEASE_VERSION` to the version that finished rolling out.

```sh
set -eu
releases_url="${DENREI_URL}/api/workspaces/${DENREI_WORKSPACE}/projects/${DENREI_PROJECT_ID}/releases"
releases=$(curl --fail-with-body --silent --show-error \
  --header "Authorization: Bearer ${DENREI_API_KEY}" \
  --get --data-urlencode "version=${RELEASE_VERSION}" "$releases_url")
release_id=$(printf '%s\n' "$releases" | jq -er --arg version "$RELEASE_VERSION" \
  'if length == 1 and (.[0].version | ascii_downcase) == ($version | ascii_downcase)
   then .[0].release_id else error("Expected one release with this version") end')

curl --fail-with-body --silent --show-error \
  --header "Authorization: Bearer ${DENREI_API_KEY}" \
  --header 'Content-Type: application/json' --data '{}' \
  "$releases_url/$release_id/ship"
```

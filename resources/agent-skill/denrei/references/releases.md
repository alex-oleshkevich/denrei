# Plan and record a release

1. Find the release with `release_list {project: "ABC", version: "3.2"}`. The match ignores letter case and skips canceled and trashed releases. Take the `release_id` from the row. If you need a new release, use `release_create`. A script that retries a create must pass an explicit version. If that version already exists, look it up and confirm it is the intended release before continuing.
2. Put issues in the release with `issue_update {key: "ABC-12", release: "<release_id>", apps: ["Web"]}`. Omit `apps` to keep the issue's existing apps. Use `project_get {project: "ABC"}` to find app names and `issue_list {project: "ABC", release: "<release_id>"}` to review the plan.
3. Write user-facing Markdown with `release_update {release_id: "<release_id>", release_notes: "…"}`. Read `release_get {release_id: "<release_id>"}` to review the issues and readiness reasons before releasing. Move the release on with `release_update {release_id: "<release_id>", status: "Code freeze"}`; `project_get` lists the names. This locks its scope (see Locked scope).
4. Report a live app version outside a release with `app_set_version {app_id: "<app_id>", version: "3.2"}`. Get the id from `app_list {project: "ABC"}`. Reporting the current version again changes nothing.
5. When the release has apps, report each app as it rolls out with `delivery_report` (see [Report deliveries](#report-deliveries)). The release is released by itself when the last app goes live.
6. To release by hand, call `release_ship {release_id: "<release_id>"}` to mark the release as released, mark its apps live and record their versions. The optional `released_on` is a date in `YYYY-MM-DD` format and defaults to today in UTC. Readiness is advisory. Unfinished issues stay in the release unless you pass `move_unfinished_to`, the `release_id` of another planned release of the project; finished issues never move. Any other target gives a 422 and nothing is released. Repeating the call on a released release changes nothing.

## Locked scope

A release in a stabilizing status, such as Code freeze or Staging, is locked. An API key or MCP cannot add an issue to it: the reply is 422, "Release 3.2 is in Code freeze. Only a person can add a late fix." Tell the user and stop; do not work around it. Only a person can add a late fix, in the interface or with a session request that sends `late_fix: {reason?}` (at most 500 characters).

While a release is locked:

- A finished issue cannot leave it. An unfinished one can.
- A new sub-issue of an issue in it gets no release.
- A key or MCP cannot change its version, apps or app versions.
- A key or MCP cannot move it, or a released or canceled release, back to a planning status.
- An issue you trash or restore stays in it, and its timeline shows both. Only a person can restore an issue that was trashed while the release was still in planning.

With `AUTH_MODE=none` there is no login, so a request without a key counts as the local person. An agent on that machine must still send its key: without it the lock does not stop the agent.

## Report deliveries

`delivery_report {project: "ABC", app: "web", version: "3.2", status: "live"}` records where one app of a release stands. `version` is the app's version in the release. `status` is a delivery status name of the app, or a category: `pending`, `active`, `live` or `failed`, which picks the first status of that category. CI scripts can send the category, so that renaming a status does not break them. The app is matched by name, so update CI after renaming an app. `url` is an optional `http` or `https` link to the run; without it the stored link stays.

The release is the open one that holds the app at this version. If several do, the reply is 409: send `release` with its version. With none open, the most recently released one is used. Canceled and trashed releases are never used. The reply is `{release: {release_id, version, status}, app, status, changed, released}`. Repeating a report changes nothing.

An app that goes live records its live version. When it was the last one, an open release is released, also from a locked status, and its unfinished issues move to the next planned release (earliest target date, then creation time). Without one they stay. A report after the release changes only the delivery status; nothing reopens. Each user may send 60 reports a minute.

From CI, with the variables of the next section:

```sh
curl --fail-with-body --silent --show-error \
  --header "Authorization: Bearer ${DENREI_API_KEY}" \
  --header 'Content-Type: application/json' \
  --data "{\"app\":\"web\",\"version\":\"${RELEASE_VERSION}\",\"status\":\"live\"}" \
  "${DENREI_URL}/api/workspaces/${DENREI_WORKSPACE}/projects/${DENREI_PROJECT_ID}/deliveries"
```

## Record a release from CI

This releases by hand, for a release without apps or a job that rolls out every app at once.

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

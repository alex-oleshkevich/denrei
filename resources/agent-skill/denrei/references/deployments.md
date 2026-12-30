# Report deploys and previews

Denrei records what runs where. It deploys nothing: a script, CI or an agent does the work and reports it. A deployment says which commit runs in an environment. It never changes the version of an app in a release: record that with the release tools.

An **environment** is a place where the code of a project runs, such as Staging. A **preview** is an environment for one pull request. An owner or admin creates permanent environments in the Denrei app. An API key cannot create, edit or delete them. A report with `pull_request` creates a preview.

## Report a deploy

Use `deployment_report`. Report `running` before you deploy:

```
deployment_report {project: "ABC", environment: "Staging", status: "running", ref: "main", sha: "c116569"}
```

The reply is `{deployment}`. Report the result with its `deployment_id`:

```
deployment_report {deployment_id: "<id>", status: "succeeded", url: "https://staging.example.com", issues: ["ABC-12"]}
deployment_report {deployment_id: "<id>", status: "failed", error: "<the end of the output>"}
```

| Field | Rule |
|---|---|
| `status` | `running`, `succeeded`, `failed` or `removed`. |
| `environment` | The name, letter case ignored, at most 60 characters. An unknown name without `pull_request` is refused, and the message lists the names. |
| `pull_request` | `https://github.com/{owner}/{repo}/pull/{number}`. Only for a preview. |
| `url` | Where the environment answers. Saved on `succeeded`. |
| `sha` | The deployed commit, 7 to 64 hex characters. Denrei finds a rollback by it, so send the full hash, or the same length every time. |
| `issues` | The keys of the issues that are now in the environment, at most 500. Counted on `succeeded`. Unknown keys are ignored. |
| `error` | At most 4,000 characters. Saved on `failed`. |
| `log_url` | The log of this deploy. |

`url` and `log_url` are `http` or `https`. A new deployment cancels an active older one in the same environment. When a commit that ran there before succeeds again, it is a rollback: the issues that later deployments brought leave the environment.

## Previews

Report a preview under one name for each pull request, such as `web-pr-97`, with `pull_request` in the `running` report. The issues of that pull request show the preview, also if Denrei learns about the pull request later. Put the repository in the name: a name that belongs to another pull request is refused. When the pull request closes, report `removed`, also with `pull_request`, so that you never delete the preview of another one:

```
deployment_report {project: "ABC", environment: "web-pr-97", pull_request: "https://github.com/acme/web/pull/97", status: "removed"}
```

The preview and its history are deleted. The reply is `{removed: true}`, also when the preview is already gone.

## Report from CI

Create a personal API key with write access limited to the project and store it as the CI secret `DENREI_API_KEY`. Set `DENREI_URL` to your instance's base URL, `DENREI_WORKSPACE` to the workspace slug and `DENREI_PROJECT_ID` to the `project_id` that `project_list` returns.

A permanent environment. The issue keys come from the history, so check out more than the newest commit:

```sh
set -eu
deployments_url="${DENREI_URL}/api/workspaces/${DENREI_WORKSPACE}/projects/${DENREI_PROJECT_ID}/deployments"
denrei() {
  curl --fail --silent --show-error --retry 5 --retry-connrefused \
    --header "Authorization: Bearer ${DENREI_API_KEY}" --header 'Content-Type: application/json' "$@"
}

deployment_id=$(denrei --data "{\"environment\": \"Staging\", \"status\": \"running\", \"sha\": \"$(git rev-parse HEAD)\"}" \
  "$deployments_url" | jq -er .deployment_id)
issues=$(git log --format=%s -200 | grep -oE '[A-Z][A-Z0-9]{1,4}-[0-9]+' | sort -u | jq -Rsc 'split("\n") | map(select(. != ""))')

if ./deploy.sh; then
  denrei --request PATCH --data "{\"status\": \"succeeded\", \"url\": \"https://staging.example.com\", \"issues\": $issues}" \
    "$deployments_url/$deployment_id"
else
  denrei --request PATCH --data '{"status": "failed", "error": "deploy.sh failed"}' "$deployments_url/$deployment_id"
  exit 1
fi
```

A preview, with `PR_NUMBER` and `REPOSITORY` (`owner/repo`) from CI:

```sh
set -eu
deployments_url="${DENREI_URL}/api/workspaces/${DENREI_WORKSPACE}/projects/${DENREI_PROJECT_ID}/deployments"
denrei() {
  curl --fail --silent --show-error --retry 5 --retry-connrefused \
    --header "Authorization: Bearer ${DENREI_API_KEY}" --header 'Content-Type: application/json' "$@"
}
preview="${REPOSITORY#*/}-pr-${PR_NUMBER}"

deployment_id=$(denrei --data "{\"environment\": \"${preview}\", \"pull_request\": \"https://github.com/${REPOSITORY}/pull/${PR_NUMBER}\", \"status\": \"running\", \"sha\": \"$(git rev-parse HEAD)\"}" \
  "$deployments_url" | jq -er .deployment_id)

if ./deploy-preview.sh "$preview"; then
  denrei --request PATCH --data "{\"status\": \"succeeded\", \"url\": \"https://${preview}.preview.example.com\"}" \
    "$deployments_url/$deployment_id"
else
  denrei --request PATCH --data '{"status": "failed", "error": "deploy-preview.sh failed"}' "$deployments_url/$deployment_id"
  exit 1
fi
```

When the pull request closes:

```sh
curl --fail --silent --show-error --retry 5 --retry-connrefused \
  --header "Authorization: Bearer ${DENREI_API_KEY}" --header 'Content-Type: application/json' \
  --data "{\"environment\": \"${REPOSITORY#*/}-pr-${PR_NUMBER}\", \"pull_request\": \"https://github.com/${REPOSITORY}/pull/${PR_NUMBER}\", \"status\": \"removed\"}" \
  "${DENREI_URL}/api/workspaces/${DENREI_WORKSPACE}/projects/${DENREI_PROJECT_ID}/deployments"
```

## Write an integration

A webhook tells your program what to do, so it needs no access to GitHub:

| Event | What to do |
|---|---|
| `pull_request.ci_passed` | Run `change.sha`. It comes again after a reopen, and once for each linked issue. |
| `pull_request.merged`, `pull_request.closed` | Remove the preview of `change.url`. |
| `environment.deleted` | Somebody removed the environment in Denrei, or you reported `removed`. Stop what runs there. |

Every pull request event has `change.url`, `sha`, `branch`, `is_draft` and `is_fork`. The last four are absent when GitHub did not send them. Events can arrive twice or out of order, so make each action safe to repeat. Denrei sees only pull requests with an issue key in the title.

- Run one job at a time for each environment.
- Report `running` first. It cancels an older deployment that is still active.
- Stop on 409: a newer deployment replaced yours, or yours is already finished.
- Repeat a report that fails to arrive. The same final status twice changes nothing.
- Never run code from a fork: refuse a pull request unless `is_fork` is `false`.
- Put previews on their own cluster and domain. A subdomain of your app's domain could read its cookies.
- Get the issue keys with `git log --format=%s -200 | grep -oE '[A-Z][A-Z0-9]{1,4}-[0-9]+' | sort -u`.

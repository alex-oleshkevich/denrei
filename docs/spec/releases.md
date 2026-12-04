# Apps, builds, releases, planning, CI CLI

Original spec sections: §4.7, §4.8. Section numbers (§) in this file keep the original spec numbering; see the map in `README.md`.

The model has **three nouns**: **App** (something you ship), **Release** (a dated plan covering one or more apps), **Build** (an automatic record from CI). Nothing else is a first-class concept. The shapes shown below are illustrations, not the definition: the model fits one web app, many independent apps, apps shipped together, continuous-only services and libraries alike.

### 4.7a Environments and deployments — P0
Environments are a **project-level** concept, independent of App, Release and Build, so a plain web app with continuous deploys and no Apps or Releases still sees what is live where.

Environments have their own per-project switch (Settings → Features → **Environments and deployments**), separate from **Releases and apps**: with it off the Environments page, the issue Deployed row, list column and filter, and the epic rollup are hidden; data is kept. A single **Releases and apps** switch hides Releases, the planner, changelog and Apps together (Apps exist to plan releases). See domain-model.md, Project features.

**Environment**: name, kind (`staging`, `production`, `other`), **lifetime** (`permanent` or `temporary`), optional URL.
- **Permanent** environments are the ones people configure in Settings → Environments (Staging, Production). New projects start with Staging and Production. Settings adds, edits, reorders and deletes them (confirm, Undo). Their order is the path a change travels; "before" and "after" below follow it.
- **Temporary** environments are never created in settings. The first deploy signal naming an unknown environment with `--temporary` creates one, normally for a pull request: `denrei deploy --env pr-412 --temporary --pr 412 --url …`. Extra fields: `pr`, `branch`, `status` (`starting`, `live`, `stopped`, `failed`), created time, stopped time. Their name is the PR (`pr-412`), their kind is `other`, and they are not part of the path.
- The project setting **URL pattern** (`https://pr-{pr}.mobile.acme.dev`) supplies the URL of a temporary environment when its signal has none.
- A later deploy to the same name updates the environment (new SHA, a Deployment record) and brings a stopped one back.
- **Ending**: `denrei deploy stop --env pr-412`; the VCS webhook for a PR closed or merged; a GitHub `deployment_status: inactive`; or auto-stop. The project setting **Stop temporary environments after N days without deploys** defaults to 7. A stopped environment leaves the active list and stays in history for 30 days. A periodic sweep stops temporary environments whose webhook was missed (their PR is known closed, or they went stale), so a lost event does not leave one running.

**Deployment**: a record created only by CI, the `deploy` signal or an agent; never planned by hand.
- Fields: environment, optional app, commit SHA, optional version, optional PR number, URL, status (`ok`, `failed`, `running`), completeness (`complete`, `partial`; `complete` unless said otherwise), time, actor (CI, agent or human), issues it contains.
- Each deployment has its own permanent URL: the Environments page URL with its environment dialog open on that deployment (`/<workspace>/p/<project>/environments?env=<env>&deployment=<id>`), shown as a link and copyable in the environment dialog, for agents and PR comments; it never changes and does not depend on the environment's URL.
- A deployment that redeploys an older SHA to the same environment after a different SHA ran there is flagged **Rollback**.
- Issues are found the same way builds find them (key, PR and branch extraction from the commits of the PR or since the environment's last deployment).
- Apps and environments link through the track: a track step may name a permanent environment (web and server presets link to the matching one; store steps such as TestFlight stay unlinked). A build reaching a linked step counts as a deployment of that environment.

**Derived, no extra data**
- *Issue reach*: per permanent environment, the latest `complete` `ok` deployment that contains the issue; plus the temporary environments that contain it (live ones first). Partial deployments never count as reach.
- *Current deployment*: the newest successful, complete deployment of an environment. The Deployed row, the pipeline cards and "→ N waiting" all use it; a newer partial or failed deployment does not replace it.
- *Waiting*: issues present in the previous permanent environment but not in this one (on Staging, not yet on Production), counting complete deployments only.
- *Furthest environment*: the last permanent environment in order that the issue reached; with none, "Temporary" while one of its temporary environments is live.
- *History clean-up*: deployments older than 30 days are dropped, except the current deployment of every permanent environment and the deployments of live temporary environments.

**Where it shows**
- **Project → Environments** page: permanent rows first (name, kind, URL, current deployment, "N waiting"; a row opens a dialog with the deployment history and the waiting issues), then a group "Temporary · N live" with one row per live environment (PR name, branch, URL, issues, last deploy; row menu **Stop** with confirm), then a collapsed "Stopped (30 days)" group. A project with none explains the feature and links to settings.
- **Deploy health** (with Sentry connected; integrations.md §4.13.7): each permanent environment card shows "Sentry: N new issues since this deploy" (Sentry issues first seen after its current deployment), linking to a **New errors** tab of the environment dialog. That tab lists the Sentry issues first seen in a deployment (the one in the URL, else the current one), each with "Create issue" or the issue that tracks it; history rows show "N new errors" to open it for that deployment.
- **Issue**: a *Deployed* property with one chip per permanent environment reached (`Staging · 2h`), then under a "Temporary" label one chip per temporary environment (`#412 ↗` with a live dot while live; `#412 stopped` without a link, stop time in the tooltip), or "Not deployed". The activity shows "Deployed to Staging · a1b2c3d", "pr-412 is live" and "pr-412 stopped". Agent context for the issue lists the environment URLs and its live temporary environments, so agents can test there and attach evidence with `captured.env` (e.g. `pr-412`).
- **Issue lists**: a *Deployed* display property (pill with the furthest environment) and a filter "Deployed to: <environment> / Not deployed", also by environment kind (staging/production/other) and by deploy state (failed, rolled back).
- **Epic**: a rollup row such as "Production 4/6 · Staging 6/6" over permanent environments.
- **Settings**: Environments (permanent list), a deploy snippet with the `deploy`, `--temporary` and `deploy stop` lines plus a GitHub Actions example that stops the environment when the PR closes (with copy buttons), the URL pattern, the auto-stop days, an optional "Mark issues Done when deployed" scoped to one chosen environment (off by default; a successful, complete deployment to that environment moves its issues to Done), and the Sentry group: "Resolve in Sentry when" and "Watch Production after a fix" (1 hour, 24 hours by default, 7 days).

### 4.7 Apps and builds — P0
**App**
- Fields: name, platform (`ios`, `android`, `web`, `server`, `desktop`, `library`, `other`), optional **product** (free-text group such as "Courier", used for grouping and quick-select), version scheme (`semver`, `calver`, `build`), **mode**, **track**, owner, repository, path filters, CI access key (rotatable; personal tokens rejected).
- **Mode**: `planned` apps ship in dated releases. `continuous` apps have only builds: every deploy is a build and there is nothing to plan.
- **Track**: the ordered delivery steps of the app. Defaults come from the platform and are fully editable (add, rename, reorder, remove):
  - iOS: Internal → TestFlight → App Store
  - Android: Internal → Beta → Play Store
  - server: Staging → Production
  - web: Preview → Production
- Optional **rollout** on the last step: shows a phased percentage (1 → 10 → 50 → 100).
- Delete → recently deleted, restorable for 30 days (Undo).

**Build**: a record CI creates; never planned by hand.
- Fields: app, number, version, commit SHA, track step reached, status (`ok`, `failed`, `running`), time, issues, release (when the version belongs to one).
- A build advances the track of its app inside the release that contains that version.
- Builds show on the app page (feed grouped by day; filter by step and failed-only) and as a **Builds** tab in a release.

**Issue reach** (derived, no extra data): an issue lists its **affected apps** (multi). For each affected app in the issue's release, reach is the release version plus the furthest track step whose build contains the issue: `Courier iOS · 3.2.0 · TestFlight`. Promotion needs no special logic: CI scans commits since the app's last build, so the issue moves forward when its commits reach a later step.

**Example shapes** (illustrations only)
- *Single web app*: one app on Preview → Production, one release at a time.
- *Apps shipped together*: iOS and Android apps of one product in one release with a shared version.
- *Independent apps*: each app has its own releases and versions.
- *Continuous service*: an API server in `continuous` mode; builds only, no releases.

**Dropped from Linear**: plan gating and limits, multi-team ownership, AI setup skill, release-triggered Asks/Intercom automations.

### 4.8 Releases and planning — P0
**Release**: a dated plan of what ships when, covering one or more planned apps.
- Fields: name (free text: "3.2", "December", "Hotfix 3.2.1"), target date, optional freeze date, **stage** (`planned → in progress → code freeze → QA → shipped`, plus `canceled`; one stage per release), notes, issues, links, attached documents.
- Per app in the release: **version** (an optional release-level version is the default for all its apps; each app can override), track step reached, rollout %, shipped time.
- Code freeze and QA are stages, not a separate switch: while a release is in either, its scope is locked and new issues are rejected. Move the release back to *In progress* to add more. Stages are fixed (no per-workspace stage toggles or approval gates).
- An issue belongs to one release; filter and group any view by release, stage, app or product.
- **Status automations** on shipped, optionally limited to apps (pattern: PR merged → `Merged`, last track step reached → `Done`). Linear's PR rule kept verbatim: update if no linked PRs, or if a *closing* PR is merged and no closing/contributing PR is still open; issues with only contributing PRs are not moved.
- **Release notes**: write manually or "Generate with agent" (opens an agent session on the release; any delegated agent), formatted by a template, with an optional section per app. The generator can embed screenshots from verified evidence. The **Changelog** lists shipped releases' notes chronologically.
- **Shipping by hand**: CI normally drives it (last track step reached). *Ship release…* (the Advance button in the QA stage, or choosing *Shipped* in *Move to…*) opens a confirm dialog instead of changing the stage at once. It shows readiness (a warning when the release isn't ready, linking to the Readiness tab, but shipping is allowed) and lists the open (not done) issues with one choice: move them to the next upcoming release sharing an app (default) or, when there is none, unschedule them; or leave them in the shipped release. Confirming sets every app to its last track step, stamps the shipped date, applies the rollover and toasts "Released 3.2.0" with an Undo that reverts all of it. Shipped releases appear in the Changelog.
- **Release page layout**, top to bottom:
  1. *Breadcrumb bar*: `Project › Releases › name`; on the right the primary **Advance** button (with the warning pill when there are problems), the "…" menu, then notifications. On narrow screens the middle crumbs truncate first (the release name stays visible) and Advance stays in the bar as an icon-only button (arrow icon; the label is its accessible name).
  2. *Title block*: release icon and name only. Stage, date and owner are not repeated here; they live in the aside.
  3. *Progress strip*: the one progress element. The five stages as small labels joined by a hairline connector; passed stages checked and `fg-secondary`, the current one bold and `fg-primary`, later ones tertiary. Read-only, one line, scrolls sideways when it does not fit. Hidden for a canceled release.
  4. *Tabs*: Issues (count) · Apps · Readiness (count of open problems) · Builds · Notes. There is no health line and no apps summary: the Advance button's warning pill and the Readiness count carry the signal, and the Apps tab lists the apps.
  The properties aside ("Properties") shows target date (with its relative form, "in 5 days" or "3 days overdue" in the error colour), then owner. The stage is not repeated there (the progress strip is its one place), except for a canceled release, which has no strip: its aside starts with a "Canceled" row (dot and word).
- **Advance rules**: the stages run `planned → in progress → code freeze → QA → shipped`. The Advance button always names what happens next: *Move to In progress*, *Freeze code*, *Start QA*, *Ship release…*. It is never disabled: when the readiness check finds problems (blocked issues, issues not ready, issues planned before a blocker, issues missing from CI) a small warning pill with the count ("2 blockers" when blockers exist, otherwise "N to review") sits on the button, and the move is still allowed.
  - Clicking opens the **Advance dialog**: one sentence on what the move does (code freeze "Locks the scope; new issues are rejected."; QA "Keeps the scope locked."; in progress "Unlocks the scope; new issues can be added again." when coming back from a locked stage), the open problems that apply to a forward move, each linking to the Readiness tab, and the published, enabled workflows that the move triggers under **Also runs** (hidden when none; the stage change fires them, `workflows.md` §4.22). Primary *Move to <stage>*, secondary Cancel. Shipping uses the ship dialog above instead.
  - A move toasts "Moved 3.2 to Code freeze" with **Undo** (moves it back).
  - The "…" menu: *Propose re-plan* (opens an agent session on the release), *Move back to <previous stage>* (same dialog), *Move to…* (submenu of every stage, the only way to jump more than one step), *Open planner*, *Copy link*, *Cancel release* (confirm; Undo toast), *Delete release* (confirm; not for shipped releases).
  - Shipped and canceled releases show **Reopen** in place of Advance (shipped → QA, canceled → In progress), after a confirm, with an Undo toast.
- **Promote an app by hand** (Apps tab): each app row has a small button naming the app's next track step ("→ App Store", tooltip "CI normally advances this") that, after a confirm ("Mark Consumer iOS 3.2.0 as reaching App Store?"), records a build at that step so reach, readiness and the build list update, with an Undo toast. An app at its last step shows "Shipped". Canceled releases have no Promote control.

**Planning** (our addition; CI is the truth for what shipped, planning is the intent):
- The planner board: backlog on the left, a lane per upcoming release; drag issues in. Filter by product or app. Cards show affected-app chips.
- **New release**: pick apps (a product quick-select adds all its apps), version (shared or per app), dates, stage.
- **Definition of Ready** (project setting, rules toggled individually; P0): an issue is ready to plan when it has acceptance criteria, an affected app, no open input requests, and is not blocked by an unplanned issue. The planner **refuses** not-ready issues (drag, bulk, epic planning) and lists the gaps; **Allow anyway** overrides, and the override is logged in the event log.
- **Dependency-aware planning** (P0): planning an issue into a release earlier than (or without) a blocker shows a warning on the card and in readiness. For an epic, the **critical path** is the longest `blocks` chain among its issues (by issue count); the epic shows its **earliest release** (the first release in which that chain can finish).
- Planning an **epic** onto a release plans every current and future child issue into it; per-issue override allowed.
- **Readiness** per release: % done, blocked issues, open/failing PRs, **missing** (planned, not yet attached by CI), **unplanned** (attached by CI, never planned), days to target date, **evidence coverage** (claimed or verified criteria with ≥ 1 evidence), **stale evidence** count ("—" until VCS lands, E13); a **not ready** list with each issue's Definition of Ready gaps and dependency warnings. **Propose re-plan** (P1) on readiness and in the release header health line opens the Assistant plan proposal card (`assistant.md` §4.17): moves between releases with gaps and warnings, applied only on Apply.

**Suggested version**: the next version is proposed per app from the issues in scope and the app's version scheme.
- `semver`: any `breaking` issue → major, otherwise any feature → minor, otherwise fixes only → patch; counted from the app's latest shipped version.
- `calver`: from the release target date.
- `build`: increment the last build number.
- Shown with a plain reason ("4 features, 2 fixes → minor"). It is only a suggestion: the version can always be overridden.
- When the scope later drifts from the planned version (e.g. a breaking issue joins a minor release), the release shows a quiet hint; nothing changes automatically.

**CI** — `denrei build report` and `denrei release update|complete`:
- `build report` (run on every CI build/deploy) scans `<app's last build sha>..HEAD` (override `--base-ref`), filters by `--include-paths` / the app's path filters, extracts issue keys from commit subjects, PR/MR refs and branch names (`--no-branch-ref-detection`, `--issue-pattern`), and records a build for `--app` at `--step` (default: the first track step; `--status ok|failed|running`). The build attaches to the release containing its version; for a `continuous` app it is only a build. Reaching the last step marks that app shipped in the release; when every app has shipped, the release becomes `shipped`.
- `release update --stage=…` and `release complete` (targeting by `--release`, else the latest in progress); `--app` and `--release-version` set a per-app version or step.
- Flags: `--name`, `--description`, `--link`, `--document[-file]`, `--release-notes[-file]`, `--json`, `--dry-run`, `--timeout`.
- VCS: any registered VCS provider (§4.13.2), auto-detected from the remote; `DENREI_VCS_PROVIDER` override. CI templates ship as part of each CI integration (§4.13.3).
- The app page's Builds tab, and Settings → Apps right after creating an app, show a compact **Send builds from CI** box: a copyable snippet per CI (GitHub Actions, plain curl) running `denrei build report --app <slug> --version $VERSION --build $BUILD --step <first track step>` with the access key as the `DENREI_ACCESS_KEY` secret. The empty Builds state points to it. Rotating an access key confirms first and cannot be undone.
- Alternative to the CLI: any system can POST a `deploy` **signal** (§4.13.6); the CLI is a thin client of that endpoint.

# Settings parity: Profile, Workspace, Members, Labels

Status: **reviewed 2026-12-09 (section 9), ready for ST.1.** Scope approved by the user 2026-12-09. The schema in 4.1 and
the glossary edits in 4.2 were **approved by the user 2026-12-09** (without `users.job_title` and without the
fiscal month and region, both struck). No question is open. Beads: epic dn-b55, tasks ST.1-ST.11 = dn-b55.1-dn-b55.11; follow-ups dn-2wo (SortHeader in EpicColumnsHeader), dn-f7ef (Clerk sync), dn-void (password change), dn-03ad (Members filter to the standard filter bar). Prototype root: `../tasktracker/ui/src` (written `proto:` below).

Out of scope, owned elsewhere: the select controls and the wide settings layout (dn-xbb, done). This plan
calls the existing kit `OptionSelect` (`packages/kit/src/components/app/settings/select.tsx:23`) and
`SettingsPage` (`ui/src/layouts/SettingsLayout.tsx:25-37`) as they are.

## 1. Scope (from the user, 2026-12-09)

1. **Profile**: picture hue, full name, username, email, and "Leave workspace" (title struck by the user 2026-12-09)
   (`proto:features/settings/ProfileSection.tsx:17-121`). Say which fields Clerk owns and which Denrei owns.
2. **Workspace**: logo hue, name, URL slug with its check, and the danger zone with a typed-confirm
   delete (`proto:features/settings/GeneralSection.tsx:45-145`, dialog `:151-222`). Time and region struck by the
   user 2026-12-09.
3. **Members**: Joined and Last seen columns, a role select per row, the Agents and Suspended groups (our "Disabled"), Export CSV
   (`proto:features/settings/members/MembersSection.tsx:172-251,283-325`, `member-rows.tsx`).
4. **Labels**: the issue count column, sortable column headers instead of the sort select, merge and inline
   rename (`proto:features/settings/labels/LabelsSection.tsx:13-190`, `label-rows.tsx:117-339`).

## 2. Current state

- **Profile** is a placeholder: `ui/src/routes/$workspace/settings/profile.tsx:8` ("Your name, email and password
  will be edited here."). The API has `GET /api/me` only (`src/http/handlers/me.rs:15-30`), returning `UserView`
  (`user_id`, `name`, `email`; `src/http/handlers/sessions.rs:17-31`) and `WorkspaceView`s (`workspace_id`, `name`,
  `slug`, `role`; `src/http/handlers/workspaces.rs:12-28`). `users` has `name`, `email`, `email_verified_at`,
  `password`, `external_id`, `kind` (`database/migrations/..._000000_...:5-16`, `..._000019_...:7`); no hue,
  username or title. Every avatar is indigo: kit `AvatarHue = "indigo"` (`packages/kit/src/components/app/people.tsx:7`);
  callers hard-code it (`ui/src/features/issues/issue-people.ts:13`, `features/settings/members/MembersSection.tsx:16,238`,
  `layouts/Sidebar.tsx:165`, `features/settings/agents/AgentsSection.tsx:52`, `features/settings/runners/runner-rows.tsx:41`).
- **Auth modes** (`docs/spec/auth-modes.md`): `none` (local owner, no password), `password` (framework session),
  `clerk`. Clerk "supplies identity only (`external_id`, email, name, avatar)". Measured in code: Clerk's name and
  email are copied once, when the user row is created (`src/http/clerk.rs:50-91`, `fetch_profile` `:157-205`); a
  later Clerk change never reaches Denrei. The client knows the mode from `/api/config` (`ui/src/auth/queries.ts:6-10`).
  `email_verified_at` is never read (`rg email_verified_at src` = the model and the factory only).
- **Leave**: no endpoint. `PATCH …/members/{user_id}` refuses yourself and owners with 403
  (`src/http/handlers/members.rs:161-163`); the spec says "nobody changes their own role or status"
  (`docs/spec/domain-model.md:69`). Owners are never granted (`domain-model.md:69`), so a workspace has exactly one owner.
- **Workspace** is a placeholder: `routes/$workspace/settings/workspace.tsx:8`. API: `POST /api/workspaces`
  (`workspaces.rs:79-86`, slug rules `:67-77`: `\A[a-z0-9][a-z0-9-]{1,46}[a-z0-9]\z`, `NotReserved`, unique;
  race caught by `is_taken_slug`, `src/actions/workspaces.rs:30-41`) and `GET /api/workspaces/{slug}` (`:109-118`).
  No update or delete. `workspaces` has `name`, `slug`, `last_sync_id`; no hue. Every workspace table cascades from
  `workspaces` (checked in all 28 migrations: direct FK `cascade_on_delete`, or through `projects` /
  `workspace_members`). File blobs live under `files/{workspace_id}/` (`src/actions/files.rs:66`) and outlive their
  rows. The sidebar's workspace mark is a `bg-brand` letter (`layouts/Sidebar.tsx:99-101`). Nobody handles a live
  `workspaces` change on the client (`rg '"workspaces"' ui/src` = query keys only); the hub can load one
  (`src/hub.rs:196-198`).
- **Members** (`features/settings/members/`): search, a filter select (`MembersSection.tsx:39-45,111`), groups
  Active, Invited, Disabled (`:47-51`), agents filtered out (`:93`), role shown as a `Pill` (`member-rows.tsx:145-152`),
  role change in the row menu (`MembersSection.tsx:252-263`), Joined column exists (`member-rows.tsx:71-73,153-155`).
  The filter is local state with an `OptionSelect` (`MembersSection.tsx:85,110`), not the standard filter bar; the
  row menus carry icons (`:170,196,202,246,255,266`).
  The "Suspended" group of the prototype exists as **Disabled** (status `disabled` = `removed_at` set,
  `src/actions/members.rs:40-44`). `MemberView`: `user_id`, `name`, `email`, `kind`, `role`, `status`, `joined_at`
  (`members.rs:21-29`). No last seen anywhere; sockets reconnect every 15 minutes (`MAX_SOCKET_AGE`,
  `src/http/handlers/live.rs:24`), and token callers (MCP, CLI) pass `authenticate_token`, which resolves the principal at
  `src/http/principal.rs:100-102`. Every token belongs to a human (`connections.rs:57`); agent users never
  authenticate (`src/actions/runners.rs:325-337`). Runner sockets call `principal()` again and again
  (`runner.rs:77,276`).
- **Local owner** (`none` mode): found by email on every request (`src/http/guards.rs:50-57`,
  `LOCAL_OWNER_EMAIL`), so that email must never change.
- **Deploy** runs `serve` and `schedule:work` only (`deploy/compose.yaml:36,66`, the same in `compose.prod.yaml`); no
  queue worker. Blobs are written to the default disk (`src/http/handlers/files.rs:95`).
- **Labels** (`features/settings/labels/`): search, a sort select "Name A–Z / Z–A" (`LabelsSection.tsx:28-33,132`),
  groups, archived group, inline rename from the row menu (`:186`, `RenameInput` `:249-319`), Edit dialog, **Merge
  exists** (`:188`, `LabelsSettings.tsx:55-68`, `label-dialogs.tsx:109-177`, `POST …/labels/{label_id}/merge`
  `src/routes/web.rs:215`). No column header, no issue count. `LabelView` has no count
  (`src/actions/labels.rs:18-28`). Counts live in `issue_labels` (`..._000013_...:44-50`).
- A sortable header button exists once, inline: `ui/src/features/epics/EpicColumnsHeader.tsx:18-32`.

What this plan adds: four columns and one index on our tables (4.1), `PATCH /api/me`, `PATCH` and `DELETE
/api/workspaces/{slug}`, `POST /api/workspaces/{slug}/leave`, `GET /api/workspaces/{slug}/label-counts`, a blob
sweep for deleted workspaces, last-seen writes, hue on every person and workspace, and the four forms.

## 3. Dependencies

1. dn-xbb restyles `OptionSelect` and the settings layout. This plan uses `OptionSelect`'s current props
   (`select.tsx:13-21`); no edit to that file.
2. Framework, read in `laravel-rust-0.2.0/docs` (measured against the docs, not run): `hash::check(plain, &hash)`
   (`hashing.md:100`); `storage::directories` and `storage::delete_directory` (`filesystem.md:476-494`). No queue
   job: deploy runs no worker (section 2), so blob cleanup rides the hourly `sweep_files` schedule. Mail is not needed.
3. The epic plan (`docs/plans/epic-detail.md`) adds migration `000029`; this plan's migration takes the next free
   number when ST.1 starts.
5. ST.2, ST.3 and ST.5 each add routes to `src/routes/web.rs`; whichever lands second rebases (a few lines).
4. GLOSSARY edits (4.2) land before ST.1.

## 4. Architecture

### 4.1 Schema (approved by the user 2026-12-09)

```sql
-- database/migrations/0001_01_01_0000NN_add_profile_and_workspace_settings.rs
ALTER TABLE users ADD COLUMN hue text NOT NULL DEFAULT 'indigo'
    CONSTRAINT users_hue_check CHECK (hue IN ('red','orange','amber','green','teal','blue','indigo','purple','pink'));
ALTER TABLE users ADD COLUMN username text NULL
    CONSTRAINT users_username_check CHECK (username ~ '^[a-z0-9_-]{2,32}$');
CREATE UNIQUE INDEX users_username_unique ON users (username) WHERE username IS NOT NULL;

ALTER TABLE workspaces ADD COLUMN hue text NOT NULL DEFAULT 'indigo'
    CONSTRAINT workspaces_hue_check CHECK (hue IN ('red','orange','amber','green','teal','blue','indigo','purple','pink'));

ALTER TABLE workspace_members ADD COLUMN last_seen_at timestamptz NULL;
```

- `username` is lowercase by its check, so a plain unique index is case-insensitive. Unique across Denrei: a user
  belongs to many workspaces.
- `last_seen_at` is per membership (the socket and the token are per workspace). No index: it is read with the
  member list, which is keyed by `workspace_id`.

### 4.2 Glossary edits (approved by the user 2026-12-09; the lead writes them before ST.1)

```
**Username**
: A user's optional one-word handle, unique across Denrei: 2 to 32 lowercase letters, digits, `-` or `_`.

**Member**
: A user in a workspace. A person has one role; an agent has none, only labels. A member who leaves or is removed
  keeps the record, marked as removed. The owner cannot leave; they delete the workspace instead.
```

`docs/spec/domain-model.md:69` gains: "A member can leave a workspace, except the owner." (ST.3).

### 4.3 Who owns each Profile field

| Field | `none` | `password` | `clerk` |
|---|---|---|---|
| Picture hue | Denrei | Denrei | Denrei (Clerk's avatar image is not used) |
| Full name | Denrei | Denrei | Denrei. Clerk supplies it once, at the first sign-in (`clerk.rs:78-85`); later edits are Denrei's |
| Username | Denrei | Denrei | Denrei |
| Email | **Fixed.** Read-only row, description "The local owner's email is fixed." | Denrei, saved after the current password is confirmed | **Clerk.** Read-only row, description "Managed by your sign-in provider." |
| Leave workspace | Denrei | Denrei | Denrei |

The server enforces the email rows: in `clerk` mode a body with `email` is 422 on `email` ("Your email is managed by
your sign-in provider."); in `none` mode it is 422 on `email` ("The local owner's email is fixed."), because the
local owner is found by that email on every request (`guards.rs:50-57`); in `password` mode an `email` without a correct `current_password` is 422 on
`current_password` ("Enter your current password to change your email."). Why a password: a stolen session could
otherwise change the email and then reset the password to it. The password is checked before the email's
uniqueness, so a stolen session cannot probe which emails have accounts.

### 4.4 Rust (copy as written)

```rust
// src/models/user.rs: fields added (#[default] as `kind`, user.rs:28: create! callers clerk.rs:80, guards.rs:53,
// runners.rs:325 and the user factory pass no hue)
#[default]
pub hue: Hue,
pub username: Option<String>,
// src/models/workspace.rs (#[default]: actions/workspaces.rs:16 passes no hue)
#[default]
pub hue: Hue,
// src/models/workspace_member.rs
pub last_seen_at: Option<Timestamp>,

// src/http/handlers/sessions.rs: UserView gains
hue: Hue,
username: Option<String>,
// src/http/handlers/workspaces.rs: WorkspaceView gains
hue: Hue,
// src/actions/members.rs: MemberView gains
hue: Hue,
last_seen_at: Option<Timestamp>,

// src/actions/members.rs
const LAST_SEEN_EVERY_MINUTES: i64 = 5;
pub async fn touch_last_seen(workspace_id: Uuid, user_id: Uuid) -> laravel::Result<()>;
// UPDATE workspace_members SET last_seen_at = now()
// WHERE workspace_id = $1 AND user_id = $2 AND (last_seen_at IS NULL OR last_seen_at < now() - interval '5 minutes')
// No record_change: the list shows the value it loaded. Called in live.rs `run` after active_membership (:76-79)
// and in principal.rs `authenticate_token` after the principal resolves (:100-102); not in `principal()`, which
// runner sockets call again and again (runner.rs:77,276).
// Cost: one primary-key UPDATE per socket open (every 15 min per tab) and per token request, writing at most once per 5 min.

// src/http/handlers/me.rs
#[laravel::input]
#[validate(authenticated)]
pub struct ProfileChange {
    #[validate(required, max_length(100), NoHiddenCharacters)]
    name: Sometimes<String>,
    #[validate(regex(r"\A[a-z0-9_-]{2,32}\z"))]
    username: Sometimes<Option<String>>,
    #[transform(lowercase)]
    #[validate(required, email, max_length(254))]
    email: Sometimes<String>,
    current_password: Option<String>,
    hue: Sometimes<Hue>,
}
const PROFILE_CHANGES_PER_MINUTE: u32 = 10;   // src/routes/web.rs; Throttle::per_minute(..).bucket("profile")
pub async fn update(Authenticated(user): Authenticated<User>, Valid(change): Valid<ProfileChange>) -> laravel::Result<Json<Me>>;
// empty username → NULL; email rules per 4.3 first (password before uniqueness). The unique indexes decide taken
// values, as is_taken_slug (actions/workspaces.rs:35-40): constraint users_username_unique → 422 username "That
// username is taken."; users_email_unique → 422 email "That email belongs to another account.". One transaction:
// update!, then record_change of `workspace_members` Update for the user in each active workspace (names and hues
// reach member lists and pickers).

// src/http/handlers/workspaces.rs
#[laravel::input]
#[validate(authenticated)]
pub struct WorkspaceChange {
    #[validate(required, max_length(64), NoHiddenCharacters)]
    name: Sometimes<String>,
    #[validate(required, regex(r"\A[a-z0-9][a-z0-9-]{1,46}[a-z0-9]\z"), NotReserved)]
    slug: Sometimes<String>,
    hue: Sometimes<Hue>,
}
pub async fn update(..) -> laravel::Result<Json<WorkspaceView>>;   // manager(); is_taken_slug → 422 slug; record_change workspaces Update
pub async fn destroy(..) -> laravel::Result<NoContent>;            // owner only (403); see below
pub async fn leave(..) -> laravel::Result<NoContent>;              // active member; owner → abort_with(409, "The owner can't leave. Delete the workspace instead."); sets removed_at; record_change workspace_members Update

// destroy, one transaction: collect the workspace's agent user ids (agents are users made per workspace,
// runners.rs:325-330); record_change workspaces Delete (its NOTIFY is sent at commit, so it may precede the delete
// against sync.rs:26's "last statement" note); delete the workspace (every table cascades); delete those agent users,
// now without a membership.

// src/actions/files.rs: sweep_files (hourly, console/mod.rs:17) gains
async fn delete_deleted_workspace_folders() -> laravel::Result<()>;
// storage::directories("files") on the default disk (blobs are written there, handlers/files.rs:95), then
// storage::delete_directory for each folder whose name is not a workspace id (one `id = ANY(..)` query).
// ponytail: default disk only; a changed FILESYSTEM_DISK leaves the old disk's folders, sweep both if that happens.

// src/http/handlers/labels.rs: one more handler
#[derive(Serialize)]
pub struct LabelCount { label_id: Uuid, issue_count: i64 }
pub async fn counts(..) -> laravel::Result<Json<Vec<LabelCount>>>;
// SELECT il.label_id, count(*) FROM issue_labels il JOIN issues i ON i.id = il.issue_id
// WHERE i.workspace_id = $1 AND i.deleted_at IS NULL GROUP BY il.label_id
// Labels with no issues are absent (the client reads 0). Project labels are only on that project's issues, so one
// workspace-wide query serves both the workspace page and the project page.
// Cost: one GROUP BY over the workspace's issue_labels on load and on each `labels` or `issues` change while a
// labels page is open; issue_labels is keyed by (issue_id, label_id).
```

Endpoints (codebase style: `/api` prefix, bare bodies; errors are the framework's 422 field errors and `abort_with`):

| Method and path | Who | Body | Response | Errors |
|---|---|---|---|---|
| `PATCH /api/me` | the user | `ProfileChange` | `200 Me` | 422 fields (4.3); 429 |
| `PATCH /api/workspaces/{slug}` | owner, admin | `WorkspaceChange` | `200 WorkspaceView` | 404 non-member; 403 member; 422 `name`, `slug` |
| `DELETE /api/workspaces/{slug}` | owner | | `204` | 404; 403 |
| `POST /api/workspaces/{slug}/leave` | active member | | `204` | 404; 409 owner |
| `GET /api/workspaces/{slug}/label-counts` | active member | | `200 [LabelCount]` | 404 |

`leave` is a detail action on the workspace (`rest-api`: verbs are `POST` path segments). The four writes are
session-only: they go in the `Authenticate::via::<AppGuard>()` group without `authenticate_token`
(`src/routes/web.rs:175-180`, beside connections), so no API key, OAuth or device token can change a profile, rename,
delete or leave a workspace. `label-counts` is a read and goes in the token group beside `/workspaces/{slug}`
(`web.rs:182-215`). `leave` and `label-counts` are fixed segments under `{slug}`, so nothing shadows them.

### 4.5 Decided

- **Hue for people**: kit `AvatarHue` becomes `Hue` (`people.tsx:7`), so every `--hue-*-solid` works. People come
  from `MemberView.hue`; the signed-in user from `Me.hue`.
- **Workspace mark**: the sidebar's letter tile (`Sidebar.tsx:99-101`) becomes kit `InitialMark` with the workspace
  hue; the settings row shows the same mark at 32 px. Agents keep indigo in `AgentsSection` and `runner-rows`:
  `AgentData` and `RunnerView` carry no hue, and nothing sets an agent's hue. Prototype `MonogramTile` is not ported (`InitialMark` is the
  same thing).
- **Slug change**: the saver goes to the same path under the new slug with `location.replace` (caches are keyed by
  slug, `lib/live/sync.ts:26`, so a reload is the honest reset). Other members' open apps get the live
  `workspaces` Update; `use-live-sync.ts` registers model `workspaces`: on Update it does the same replace when the current workspace's
  slug changed, and refetches `me` otherwise; on Delete it sets `accessQueryKey(slug)` to false
  (`use-live-sync.ts:9`), which shows the existing "You no longer have access" state. The "check" is the server's:
  the field shows the prototype pattern error before saving (`proto:GeneralSection.tsx:93-95`, with our rule 3-48), the server answers taken or
  reserved with 422 and a toast, and the field reverts.
- **Delete is immediate**, not scheduled (struck 10.3). Owner only; the danger zone is hidden for others. The dialog
  ports `proto:GeneralSection.tsx:151-222`: title "Delete {name}?", the text "Every project, issue, epic and page in
  {name} is deleted for good.", the next-workspace sentence, "Type {name} to confirm", primary "Delete workspace"
  (`tone: "danger"`) disabled until the typed text equals the name. After 204: refetch `me`, go to the next
  workspace or `/new`.
- **Leave**: shown to everyone; for the owner the button is disabled with the description "The owner can't leave.
  Delete the workspace instead." Others get a `ConfirmDialog` "Leave {name}?" / "You lose access to every project
  in it. An admin can add you back." / "Leave workspace", then the same navigation as delete.
- **Members groups**: Active (people), Invited, Agents (active agents), Disabled (people and agents). The
  prototype's "Suspended" is our existing "Disabled" (status `disabled`); the label stays "Disabled", one word for
  one concept with the API (the user, 2026-12-09). No counts beside group titles (the prototype's `:268` count is
  dropped). The filter select is not extended (the Agents group is enough); moving it to the standard filter bar is
  bead dn-03ad. The row menus in `MembersSection.tsx` lose their icons (menu items are text only), since ST.9
  rewrites that file.
- **Role cell**: `OptionSelect` (options `ROLES`, `roles.ts:6-9`) when the viewer can manage, the row is not the
  viewer, not the owner, not an agent, and not disabled; else the existing `Pill`; agents show the text "Agent"
  (`proto:MembersSection.tsx:300-302`). The row menu keeps "Change role" (`proto` has both).
- **Last seen**: "Online" with a `bg-success` dot when `last_seen_at` is within 20 minutes (above the 15-minute
  socket reconnect, so an open tab never flickers to "15m ago"; `proto:MembersSection.tsx:291,318-322`), else
  `ago(last_seen_at)`, else "—". Invitations and agents show "—" (agents never authenticate).
- **Export CSV**: client-side over what is loaded, all groups regardless of search and filter, columns Name, Email,
  Role, Status, Joined, Last seen (`proto:MembersSection.tsx:147-170` plus Last seen); file `members.csv`; every
  field quoted, `"` doubled, and a leading `=`, `+`, `-`, `@`, tab or carriage return prefixed with `'` (CSV
  injection). Toast "Exported
  members.csv". Visible to everyone who can see the list.
- **Labels**: a header row above the first group (`SettingsTableHeader`, `packages/kit/src/components/app/settings/layout.tsx:118`)
  with sortable "Name" (asc, then desc) and "Issues" (desc, ties by name) and a plain "Description". The sort select
  goes. The count column is `RowColumn priority={2}`, tabular, `0` when absent. Double-click on a name starts the
  inline rename (`proto:label-rows.tsx:282`); click still opens Edit; Merge stays as built. Below the card's `md` the
  header hides (`layout.tsx:120`), so mobile shows labels in name order without sorting.
- **Sort header in the kit**: a new `SortHeader` in `packages/kit/src/components/app/list.tsx` (port of
  `proto:label-rows.tsx:117-142`); the active button carries `aria-pressed`, as `EpicColumnsHeader.tsx:21`
  (`aria-sort` needs a `columnheader`, and `SettingsTableHeader` is a plain row). `EpicColumnsHeader` keeps its inline copy; a bead
  moves it (rule "second copy": that file is not touched here).

### 4.6 TypeScript (copy as written)

```ts
// packages/kit/src/components/app/people.tsx
export type AvatarHue = Hue                      // import type { Hue } from "./initial-mark"

// packages/kit/src/components/app/list.tsx
export type SortDirection = "asc" | "desc"
export type SortHeaderProps = { label: string; direction?: SortDirection; onClick: () => void; className?: string }
// direction undefined = not the active sort; renders a button with the label, aria-pressed and an arrow when active

// packages/kit/src/components/app/settings/controls.tsx: CommitInputProps gains
allowEmpty?: boolean   // commits "" too (clears an optional field); default false keeps today's behavior

// ui/src/auth/queries.ts
export type WorkspaceMembership = { workspace_id: string; name: string; slug: string; role: string; hue: Hue }
export type CurrentUser = {
    user_id: string
    name: string
    email: string
    hue: Hue
    username: string | null
    workspaces: WorkspaceMembership[]
}

// ui/src/features/settings/profile/profile-data.ts (new)
export type ProfileChange = Partial<Pick<CurrentUser, "name" | "username" | "hue" | "email">> & {
    current_password?: string
}
export function useProfile(): {
    update: (change: ProfileChange) => Promise<CurrentUser>       // PATCH /api/me, setQueryData(meQueryKey)
    leave: (slug: string) => Promise<void>                         // POST leave, then refetch me
}

// ui/src/features/settings/profile/ProfileSettings.tsx (new block)
export type ProfileSettingsProps = {
    user: CurrentUser
    workspaceName: string
    authMode: AppConfig["auth_mode"]
    isOwner: boolean
    onChange: (change: ProfileChange) => Promise<unknown>
    onLeave: () => Promise<unknown>
}
// EmailDialog (private): current password field, shown in password mode when the email is committed

// ui/src/features/settings/workspace/workspace-data.ts (new)
export type WorkspaceChange = Partial<Pick<WorkspaceMembership, "name" | "slug" | "hue">>
export function useWorkspaceSettings(slug: string): {
    update: (change: WorkspaceChange) => Promise<WorkspaceMembership>
    remove: () => Promise<void>
}

// ui/src/features/settings/workspace/WorkspaceSettings.tsx (new block)
export type WorkspaceSettingsProps = {
    workspace: WorkspaceMembership
    nextWorkspaceName: string | null
    canManage: boolean
    isOwner: boolean
    onChange: (change: WorkspaceChange) => Promise<unknown>
    onDelete: () => Promise<unknown>
}
// ui/src/features/settings/workspace/DeleteWorkspaceDialog.tsx (new)
export type DeleteWorkspaceDialogProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    name: string
    nextWorkspaceName: string | null
    onDelete: () => Promise<unknown>
}

// ui/src/features/settings/members/MembersSection.tsx
export type WorkspaceMemberData = {
    user_id: string
    name: string
    email: string
    kind?: "human" | "agent"
    hue: Hue
    role: MemberRole
    status: Exclude<MemberStatus, "invited">
    joined_at: string
    last_seen_at: string | null
}
// ui/src/features/settings/members/members-csv.ts (new)
export function membersCsv(members: readonly WorkspaceMemberData[], invitations: readonly InvitationData[]): string
// ui/src/features/settings/members/member-rows.tsx: MemberRowProps changes
//   memberRole: MemberRole  ->  roleCell: ReactNode     (Pill, "Agent" text, or OptionSelect, built by the caller)
//   + lastSeen: ReactNode

// ui/src/features/settings/labels/label-counts-data.ts (new)
export function useLabelCounts(slug: string): ReadonlyMap<string, number>   // useLiveFetch over ["labels", "issues"]
// LabelsSectionProps gains: counts: ReadonlyMap<string, number>
// LabelsSettingsProps gains: counts: ReadonlyMap<string, number>
```

### 4.7 How the pieces connect

- Profile route reads `user` from `Route.useRouteContext()` (as `settings/members.tsx:18`), `auth_mode` from
  `configQuery`, `isOwner` from `user.workspaces.find((w) => w.slug === slug)?.role === "owner"` (as
  `settings/members.tsx:21`), and renders `ProfileSettings` with `useProfile`. `CommitInput`
  (`packages/kit/src/components/app/settings/controls.tsx:26`) commits each text field, the username with
  `allowEmpty`; a server 422 shows a toast and the field reverts to the prop value. The hue row is a `Popover` with
  kit `HuePicker` behind a `Person` trigger, the pattern of `EpicProperties.tsx:70-78`.
- `PATCH /api/me` → `record_change(workspace_members Update)` per workspace → every open members list and
  `useWorkspacePeople` (`issue-people.ts:4-29`, now reading `member.hue`) redraw the name and hue.
- Workspace route builds `WorkspaceSettings` from `user.workspaces`; `nextWorkspaceName` is the first other active
  workspace. Saves go through `useWorkspaceSettings`, then `setQueryData(meQueryKey)`.
- Members: `members-data.ts` already maps the API; the section adds the Agents group, `roleCell`, `lastSeen` and the
  Export button (`MembersToolbar` children). `onChangeRole` is the existing handler (`members-data.ts:106-113`).
- Labels: both label routes call `useLabelCounts(workspace)` and pass `counts` into `LabelsSettings` →
  `LabelsSection` (sort by count reads the same map) → `LabelRow`.

## 5. Phase 1 facts

| Field | Source | Present | Absence shown as |
|---|---|---|---|
| hue (user, workspace) | new column, default indigo | always | indigo |
| username | new nullable column | rarely at first | empty field with placeholder |
| email in Clerk mode | copied at first sign-in | always | read-only; may be stale vs Clerk (dn-f7ef) |
| last_seen_at | socket open, human token request | null for members who never opened the app since ST.1, and for agents | "—" |
| issue count | `issue_labels` × live issues | per label with issues | 0 |

## 6. Mockups (states first; ASCII, settings column 688 px, 1040 px for members and labels)

Profile:
```
 Profile
 ┌──────────────────────────────────────────────────────────┐
 │ Profile picture   Shown next to your issues…      (AK) ▾ │
 │ Full name                              [Ana Kim        ] │
 │ Username   One word, like a nickname        [@ ana     ] │
 │ Email      Changing it asks for your password [ana@x.io] │   clerk: "Managed by your sign-in provider."  ana@x.io (text)
 └──────────────────────────────────────────────────────────┘
 Workspace access
 ┌──────────────────────────────────────────────────────────┐
 │ Leave workspace   You lose access to every project       │
 │                                    [ Leave workspace ]   │   owner: disabled, "The owner can't leave. Delete the workspace instead."
 └──────────────────────────────────────────────────────────┘
```
None mode: the email row is read-only text with "The local owner's email is fixed.".
States: loaded; invalid username inline ("2–32 lowercase letters, digits, - or _"); username taken (toast, field
reverts); username cleared; password email dialog open, wrong password (field error); Clerk mode; none mode; owner; leave confirm open; mobile
375 (rows stack label above control, `@max-md/card`); dark.

Workspace:
```
 ┌──────────────────────────────────────────────┐
 │ Logo   Shown in the sidebar and on invites  [A]│
 │ Name                                [Acme     ]│
 │ URL                  [denrei.dev/ acme        ]│
 └──────────────────────────────────────────────┘
 Danger zone                                         (owner only)
 ┌──────────────────────────────────────────────┐
 │ Delete workspace  Deletes it and all its data  [Delete workspace…] │
 └──────────────────────────────────────────────┘
```
URL prefix is `location.host + "/"`. States: manager; member (fields read-only, no danger zone); slug pattern
error; slug taken (toast, revert); delete dialog empty (primary disabled), typed wrong, typed right, deleting,
failed (toast, dialog stays); only workspace ("It is your only workspace, so next you will create a new one.").

Members:
```
 [Search by name or email] [All ▾]            [Export CSV] [+ Invite members]
 Name                               Role         Joined   Last seen
 Active
 (AK) Ana Kim (you)  ana@x.io       Owner        Nov 3    ● Online
 (JB) Jonas Berg     jonas@x.io     [Member ▾]   Nov 9    2h ago
 Invited
 ( ) li@x.io  Invited 2d ago        Member       Pending  —
 Agents
 [B] Builder         builder@…      Agent        Dec 1    —
 Disabled
 (MK) Mia Kurz       mia@x.io       Member       Oct 2    on Nov 20
```
Columns Joined and Last seen hide below the card's `md` (`RowColumn` priorities 4 and 3). States: loading, error,
no match, only you, viewer is a member (no selects, no Invite), long name and email (truncate with title).

Labels:
```
 [Filter by name]                              [New group] [+ New label]
 Name ↑                    Description                      Issues
 Platform
 ● Backend                 Server work                          42
 ● Frontend                                                      7
 ● iOS   (double-click: inline rename field)                     0
 Archived ›
```
States: no labels, no match, sorted by Issues, renaming with a server error, archived open, mobile (Description and
Issues hide by priority), dark.

## 7. Flows

1. **Rename myself.** Full name → blur → `PATCH /api/me {name}` → `me` updated → sidebar and every open members
   list redraw (live `workspace_members` Update).
2. **Change email (password mode).** Email committed → dialog asks the current password → `PATCH {email,
   current_password}` → 200 closes the dialog; 422 shows the field error.
3. **Leave.** Leave workspace → confirm → `POST …/leave` → 204 → refetch `me` → next workspace or `/new`. Other
   members see the row move to Disabled live.
4. **Rename the workspace slug.** URL field → pattern check → `PATCH {slug}` → 200 → `location.replace` to the new
   slug; other members' apps receive `workspaces` Update and replace their URL too.
5. **Delete the workspace.** Owner → Delete workspace… → type the name → `DELETE` → 204 → navigate. Other members'
   apps get the live `workspaces` Delete → "You no longer have access to this workspace." (`settings/members.tsx:24-32`
   pattern); a closed app gets 404 on its next request. Within the hour `sweep_files` deletes `files/{id}/`.
6. **Change a role.** Role select → `onChangeRole` → existing `PATCH …/members/{user_id}` → toast "{name} is now
   admin".
7. **Export.** Export CSV → `membersCsv` → Blob download → toast.
8. **Sort labels by usage.** Click "Issues" → rows reorder by count within each group; click "Name" → A–Z; again →
   Z–A. A label applied anywhere → `issues` change → `useLabelCounts` refetches → counts update.
9. **Last seen.** Open the app → socket connects → `touch_last_seen` → next load of the members list shows
   "Online". A person's MCP or CLI call does the same through `authenticate_token`.

## 8. Acceptance criteria

```
AC-1  As a member, I want to set my picture color, name and username, so that teammates recognise me.
      GIVEN me in any mode WHEN I PATCH /api/me {hue: "teal", name: "Ana K", username: "ana"}
      THEN 200 with those values, GET /api/me returns them, and every workspace's members list shows teal "Ana K".
      An empty username clears it; "Ana" as username is 422 (pattern); a taken username is 422 "That username is taken.".
      Verify by: tests/me.rs; Profile page story `Default`, `UsernameTaken`; live check.
AC-2  As a member, I want my email guarded, so that a stolen session cannot take my account.
      GIVEN password mode WHEN I PATCH {email} without current_password, or with a wrong one THEN 422 on current_password
      and the email is unchanged; with the right one THEN 200. GIVEN clerk mode THEN any email is 422 on email.
      GIVEN none mode THEN any email is 422 on email and the local owner keeps working. GIVEN password mode and the
      right password WHEN the email is taken THEN 422 on email; with a wrong password THEN 422 on current_password
      only. The 11th PATCH in a minute is 429. GIVEN an API key with write scope WHEN it PATCHes /api/me THEN 401.
      Verify by: tests/me.rs (one test per mode, tests/clerk.rs for clerk); Profile stories `ClerkMode`, `NoneMode`,
      `EmailDialog`.
AC-3  As a member, I want to leave a workspace.
      GIVEN Jonas (member) WHEN he POSTs leave THEN 204, his status is disabled, GET /api/me no longer lists the
      workspace, and the members list shows him under Disabled live. GIVEN the owner THEN 409 with the message
      "The owner can't leave. Delete the workspace instead." and the button is disabled with that text. A write
      token gets 401.
      Verify by: tests/members.rs; Profile stories `Owner`, `LeaveConfirm`; live check.
AC-4  As an admin, I want to rename the workspace, change its URL and color.
      GIVEN an admin WHEN PATCH {name: "Acme Inc", slug: "acme-inc", hue: "green"} THEN 200, /acme-inc works and
      /acme 404s, the sidebar mark is green, and another member's open app moves to /acme-inc. A reserved or taken slug
      is 422 on slug; "a" fails the field check before any request; a member gets 403 and sees read-only fields; a
      write token gets 401.
      Verify by: tests/workspaces.rs; Workspace page stories `Manager`, `Member`, `SlugTaken`; live check with two browsers.
AC-5  As the owner, I want to delete the workspace after typing its name, so that it cannot happen by accident.
      GIVEN the owner WHEN the typed text differs from the name THEN "Delete workspace" is disabled; WHEN it matches and
      I confirm THEN DELETE is 204, every row of the workspace is gone (projects, issues, pages, members, its agent
      users), another member's open app shows "You no longer have access", the next `sweep_files` deletes the blobs
      under files/{id}/ and keeps other workspaces' folders, and I land on my next workspace or /new. An admin gets
      403 and no danger zone; a write token gets 401.
      Verify by: tests/workspaces.rs (counts per table after delete); tests/files.rs (sweep with a fake disk);
      DeleteWorkspaceDialog stories.
AC-6  As an admin, I want to see when members joined and were last seen.
      GIVEN Jonas opened the app 2 hours ago and Ana now THEN Ana reads "Online" and Jonas "2h ago"; a member who never
      opened it reads "—"; agents read "—"; a person's MCP call sets their own last_seen_at; a runner socket does not.
      Two requests within 5 minutes write once.
      Verify by: tests/live.rs and tests/mcp.rs (last_seen_at set, second touch is a no-op); tests/runner_socket.rs
      (unchanged); member-rows stories.
AC-7  As an admin, I want to change a role from the row.
      GIVEN I manage WHEN I pick Admin in Jonas's role select THEN his role is admin and a toast says "Jonas Berg is now
      admin"; my own row, the owner, agents and disabled rows show no select; a member viewer sees no selects.
      Verify by: MembersSection stories `RoleSelect`, `ViewerIsMember`.
AC-8  As a member, I want agents and disabled members listed apart.
      GIVEN two active agents and one disabled agent THEN the Agents group lists the two with role "Agent", and Disabled
      lists the third; no group title carries a count.
      Verify by: MembersSection story `Groups`.
AC-9  As a member, I want the member list as CSV.
      GIVEN the list WHEN I press Export CSV THEN members.csv downloads with the header Name,Email,Role,Status,Joined,
      Last seen and one row per member and invitation; a name "=cmd" is written as "'=cmd", a leading tab likewise.
      Verify by: members-csv.test.ts; story `Export` (play spies the download).
AC-10 As a member, I want each label's issue count, sortable by header.
      GIVEN Backend on 42 live issues and 1 trashed issue THEN its Issues cell reads 42; clicking "Issues" orders labels
      by count, highest first, ties by name; clicking "Name" orders A–Z, again Z–A; the header shows the arrow on the
      active column and aria-pressed. A label applied elsewhere updates the count live. The sort select is gone.
      Verify by: tests/labels.rs (label-counts, other workspace excluded, 404 for non-member); LabelsSection stories
      `SortByIssues`, `SortByName`; Labels page story.
AC-11 As a member, I want to rename a label in place.
      GIVEN a label row WHEN I double-click its name THEN the rename field opens; Enter saves; a duplicate name shows the
      server error under the field.
      Verify by: LabelsSection story `DoubleClickRename`.
AC-12 Performance: typing in any settings field re-renders only that field; opening the hue popover, the role select
      or the delete dialog reaches the next frame within 16.7 ms p95.
      Verify by: `Perf` stories on ProfileSettings, WorkspaceSettings, MembersSection.
```

## 9. Review record

Written by Claude (opus) 2026-12-09 from the tree, the framework docs and the prototype. The user approved 4.1
(without `job_title`, fiscal month and region) and 4.2 the same day.

Review 2026-12-09, by a fresh Claude reader (Plan agent, read-only, given the plan, the repo, the framework docs and
the prototype but not the author's reasoning). It found 4 blockers, 14 should-fix and 12 nits. All are applied:

- Blocker: an email change in `none` mode orphans the local owner (`guards.rs:50-57`). Fixed: email fixed there (4.3, AC-2).
- Blocker: API tokens could change the profile, delete or leave. Fixed: the four writes are session-only (4.4, ACs).
- Blocker: deploy runs no queue worker, so the job would never run. Fixed: no job; `sweep_files` deletes folders of
  deleted workspaces (4.4); this also settles the `#[job]` placement and the per-file disk.
- Blocker: agents never authenticate, so the agent case of AC-6 could not pass. Fixed: agents show "—".
- `touch_last_seen` placement (runner sockets); agent users left after a delete; `#[default]` on the hue fields;
  live `workspaces` Delete; clearing a username needs kit `CommitInput` `allowEmpty`; throttle and password-first
  order on `PATCH /me`; taken values via the unique indexes; `aria-pressed` instead of `aria-sort` and no sorting on
  mobile; the Members filter not extended (bead dn-03ad); menu icons removed in ST.9; ST.6 fixture list; no agent
  hue in ST.6. Fixed.
- Twelve wrong citations fixed (members.rs, member-rows.tsx, members-data.ts, settings/members.tsx,
  EpicProperties.tsx, GeneralSection.tsx, label-rows.tsx, principal.rs, controls.tsx, roles.ts).
- Nits: "Disabled" in scope 3; dn-xbb done; section 11 trimmed; `.find` on workspaces; AC-9 actor; CSV tab and CR;
  Online window 20 minutes; label-count cost; the handler in `labels.rs`; the `record_change` order note; ST.8 split
  (the dialog and live Delete move to ST.4); `web.rs` rebase note. Applied.

## 10. Struck

1. ~~Email verification link on change~~ (`proto:ProfileSection.tsx:71-84`): Denrei never reads
   `email_verified_at`; the current password protects the change instead (4.3).
2. ~~Editing the email in Clerk mode~~ and a "Manage account" link to Clerk: a Clerk-side change never reaches
   Denrei (`clerk.rs:50-91`), so the link would change one copy and leave ours stale (dn-f7ef).
3. ~~30-day scheduled deletion with Undo~~: needs `deleted_at` on workspaces,
   a purge job and a filter on every workspace read. Immediate delete behind the typed name.
4. ~~Transfer ownership~~: owners are never granted (`domain-model.md:69`).
5. ~~Time and region: the region row and the fiscal-year month~~ (`proto:GeneralSection.tsx:112-132`): region has no
   source, the month no reader (the user, 2026-12-09).
6. ~~"Last applied" label column, label hue popover in the row, group rows with counts, "Move to group" and
   "Change color" submenus~~ (`proto:label-rows.tsx`): not in the approved scope.
7. ~~Counts beside group titles~~ (`proto:MembersSection.tsx:268`, `label-rows.tsx:181`): no-counter rule.
8. ~~`issue_count` on `LabelView`~~: every issue-label change would then emit a `labels` change to every client
   using a label picker.
9. ~~Online from live socket presence~~: the 15-minute socket reconnect already bounds `last_seen_at`; no presence
   map needed.
10. ~~Password change on the Profile page~~: not in scope (the placeholder text mentions it); bead filed.
11. ~~Relabelling "Disabled" to "Suspended"~~: the user keeps "Disabled" (2026-12-09).
12. ~~Title (`users.job_title`)~~ (`proto:ProfileSection.tsx:87-97`): the user, 2026-12-09.
13. ~~A queued job for blob cleanup~~: deploy runs no queue worker; the hourly sweep does it.
14. ~~Last seen for agents~~: agents never authenticate; their runner presence is on the Agents page.
15. ~~Changing the email in `none` mode~~: the local owner is found by it.

## 11. Open questions

None open. Decided: time and region struck (struck 5); "Disabled" stays (struck 11); Clerk sync is dn-f7ef (struck
2); owner and admin edit the workspace, the owner deletes it; usernames are unique across Denrei; label counts come
from their own endpoint (struck 8); the owner cannot leave.

## 12. Self-consistency check

- Prose types all in code blocks: `ProfileChange` (Rust and TS), `WorkspaceChange` (Rust and TS), `LabelCount`,
  `delete_deleted_workspace_folders`, `touch_last_seen`, `CommitInputProps.allowEmpty`, `SortHeader(Props)`, `SortDirection`, `useProfile`, `ProfileSettings(Props)`,
  `useWorkspaceSettings`, `WorkspaceSettings(Props)`, `DeleteWorkspaceDialog(Props)`, `membersCsv`, `useLabelCounts`,
  `WorkspaceMemberData.hue/last_seen_at`, `MemberRowProps.roleCell/lastSeen`, `CurrentUser` fields.
- Every new column has a reader: `users.hue` (Person everywhere), `username` (Profile form),
  `workspaces.hue` (sidebar mark, Workspace form), `last_seen_at` (Members column, CSV).
- Endpoints in 4.4 match flows 1-9 and AC-1..10.

## 13. Tasks

Each under ~400 changed lines; every builder runs `just fmt` and `just verify`; UI tasks screenshot their stories in
light and dark at 375 and 1280.

- **ST.1 (dn-b55.1) Schema, hue and last seen** (sonnet). Migration 4.1; model
  fields with `#[default]` on hue; `hue` on `UserView`, `WorkspaceView`, `MemberView`; `last_seen_at` on `MemberView`; `touch_last_seen` in
  `live.rs` and `principal.rs`; tests.
  - Files: `database/migrations/0001_01_01_0000NN_add_profile_and_workspace_settings.rs`, `src/models/user.rs`,
    `src/models/workspace.rs`, `src/models/workspace_member.rs`, `src/http/handlers/sessions.rs`,
    `src/http/handlers/workspaces.rs`, `src/actions/members.rs`, `src/http/handlers/live.rs`, `src/http/principal.rs`,
    `tests/live.rs`, `tests/mcp.rs`, `tests/me.rs`, `tests/runner_socket.rs`.
  - ACs: AC-6. Source: 4.1, 4.4 (`touch_last_seen`), 4.5 "Last seen". Depends on: the lead's commit of the approved 4.2 glossary text.
- **ST.2 (dn-b55.2) Profile API** (sonnet). `ProfileChange`, `me::update`, session-only throttled route `PATCH /me`,
  email rules per mode, unique-index errors, `workspace_members` changes; tests.
  - Files: `src/http/handlers/me.rs`, `src/routes/web.rs`, `tests/me.rs`, `tests/clerk.rs`.
  - ACs: AC-1, AC-2. Source: 4.3, 4.4. Depends on: ST.1.
- **ST.3 (dn-b55.3) Workspace update and leave API** (sonnet). `WorkspaceChange`, `workspaces::update`, `workspaces::leave`,
  session-only routes; `docs/spec/domain-model.md:69` line; tests.
  - Files: `src/http/handlers/workspaces.rs`, `src/actions/workspaces.rs`, `src/routes/web.rs`,
    `docs/spec/domain-model.md`, `tests/workspaces.rs`, `tests/members.rs`.
  - ACs: AC-3, AC-4. Source: 4.4, 4.5 "Slug change", "Leave". Depends on: ST.1.
- **ST.4 (dn-b55.4) Workspace delete, sweep and dialog** (sonnet). `workspaces::destroy` (agent users too),
  session-only route, `delete_deleted_workspace_folders` in `sweep_files`; `DeleteWorkspaceDialog` + stories (Empty,
  TypedWrong, TypedRight, Deleting, Failed, OnlyWorkspace, Dark, Mobile); live `workspaces` Delete in
  `use-live-sync.ts`; tests.
  - Files: `src/http/handlers/workspaces.rs`, `src/actions/files.rs`, `src/routes/web.rs`, `tests/workspaces.rs`,
    `tests/files.rs`; `ui/src/features/settings/workspace/DeleteWorkspaceDialog.tsx`,
    `DeleteWorkspaceDialog.stories.tsx` (new); `ui/src/layouts/use-live-sync.ts`.
  - ACs: AC-5. Source: 4.4 `destroy`, `sweep_files`; 4.5 "Delete is immediate", "Slug change";
    `proto:features/settings/GeneralSection.tsx:151-222`. Depends on: ST.3 (same files).
- **ST.5 (dn-b55.5) Label counts API** (sonnet). `labels::counts`, route; tests.
  - Files: `src/http/handlers/labels.rs`, `src/routes/web.rs`, `tests/labels.rs`.
  - ACs: AC-10. Source: 4.4 `LabelCount`. Depends on: none (∥ ST.1).
- **ST.6 (dn-b55.6) Hue everywhere** (sonnet). Kit `AvatarHue = Hue` and story; `CurrentUser`/`WorkspaceMembership` types;
  `hue` from data in `issue-people.ts`, `MembersSection.tsx`, `Sidebar.tsx` (user avatar and `InitialMark`
  workspace mark); every fixture that builds `CurrentUser`, `WorkspaceMembership` or `WorkspaceMemberData` gets
  `hue` (and `last_seen_at`), through `sample-data.ts` where it can.
  - Files: `packages/kit/src/components/app/people.tsx`, `people.stories.tsx`, `ui/src/auth/queries.ts`,
    `ui/src/features/issues/issue-people.ts`, `ui/src/features/settings/members/MembersSection.tsx`,
    `ui/src/layouts/Sidebar.tsx`, `ui/src/test/sample-data.ts`; fixtures (`rg` the three types before starting):
    `router.page.stories.tsx`, `auth/guards.test.ts`, `ConsentScreen.stories.tsx`, `IssueReferences`,
    `ProjectIssues`, `Issue` and `IssueRelations` page stories, `ProjectEpics` and `Epic` page stories,
    `AppShell`, `Sidebar` and `SettingsLayout` stories, `MembersSection.stories.tsx`, `Members` and `Agents` page
    stories.
  - ACs: AC-1 (display), AC-4 (mark). Source: 4.5 "Hue for people", "Workspace mark". Depends on: ST.1.
- **ST.7 (dn-b55.7) Profile form** (sonnet). `profile-data.ts`, `ProfileSettings.tsx` (+ private `EmailDialog`), stories
  (Default, ClerkMode, NoneMode, Owner, UsernameInvalid, UsernameTaken, UsernameCleared, EmailDialog, LeaveConfirm,
  Dark, Mobile, Perf); kit `CommitInput` `allowEmpty` + story; route; Profile page stories with MSW.
  - Files: `packages/kit/src/components/app/settings/controls.tsx`, its stories;
    `ui/src/features/settings/profile/profile-data.ts`, `ProfileSettings.tsx`, `ProfileSettings.stories.tsx`
    (new); `ui/src/features/settings/index.ts`; `ui/src/routes/$workspace/settings/profile.tsx`;
    `ui/src/features/settings/Profile.page.stories.tsx`.
  - ACs: AC-1, AC-2, AC-3, AC-12. Source: 4.3, 4.6, 6 "Profile"; `proto:features/settings/ProfileSection.tsx:13-124`.
  - Depends on: ST.2, ST.3, ST.6.
- **ST.8 (dn-b55.8) Workspace form** (sonnet). `workspace-data.ts`, `WorkspaceSettings.tsx` (uses ST.4's dialog),
  stories (Manager, Member, SlugInvalid, SlugTaken, Dark, Mobile, Perf); route; live `workspaces` Update in
  `use-live-sync.ts`; page stories.
  - Files: `ui/src/features/settings/workspace/workspace-data.ts`, `WorkspaceSettings.tsx`,
    `WorkspaceSettings.stories.tsx` (new);
    `ui/src/features/settings/index.ts`; `ui/src/routes/$workspace/settings/workspace.tsx`;
    `ui/src/layouts/use-live-sync.ts`; `ui/src/features/settings/WorkspaceSettings.page.stories.tsx`.
  - ACs: AC-4, AC-5, AC-12. Source: 4.5 "Slug change", "Delete is immediate", 6 "Workspace";
    `proto:features/settings/GeneralSection.tsx:40-222`. Depends on: ST.3, ST.4, ST.6.
- **ST.9 (dn-b55.9) Members parity** (sonnet). `roleCell`, `lastSeen` and the Last seen column in `member-rows.tsx`; Agents
  group, role select, Export and text-only row menus in `MembersSection.tsx`; `members-csv.ts` + test; stories.
  - Files: `ui/src/features/settings/members/member-rows.tsx`, `member-rows.stories.tsx`, `MembersSection.tsx`,
    `MembersSection.stories.tsx`, `members-csv.ts`, `members-csv.test.ts` (new), `ui/src/features/settings/Members.page.stories.tsx`.
  - ACs: AC-6 (display), AC-7, AC-8, AC-9, AC-12. Source: 4.5 "Members groups", "Role cell", "Last seen", "Export
    CSV"; `proto:features/settings/members/MembersSection.tsx:147-325`, `member-rows.tsx:11-172`.
  - Depends on: ST.1, ST.6 (same `MembersSection.tsx`).
- **ST.10 (dn-b55.10) Labels parity** (sonnet). Kit `SortHeader` + stories; `label-counts-data.ts`; header row, count column,
  header sorting and double-click rename in `LabelsSection.tsx`; `counts` through `LabelsSettings.tsx` and both
  label routes; stories.
  - Files: `packages/kit/src/components/app/list.tsx`, `list.stories.tsx`,
    `ui/src/features/settings/labels/label-counts-data.ts` (new), `LabelsSection.tsx`, `LabelsSection.stories.tsx`,
    `LabelsSettings.tsx`, `LabelsSettings.stories.tsx`, `ui/src/routes/$workspace/settings/labels.tsx`,
    `ui/src/routes/$workspace/settings/projects.$key_.labels.tsx`, `ui/src/features/settings/Labels.page.stories.tsx`.
  - ACs: AC-10, AC-11. Source: 4.5 "Labels", "Sort header"; `proto:features/settings/labels/LabelsSection.tsx:83-144`,
    `label-rows.tsx:117-142,282`. Depends on: ST.5.
- **ST.11 (dn-b55.11) Live test and ship** (sonnet). Flows 1-9 on `just dev` in all three auth modes where they differ (none
  and password locally; Clerk on dev.denrei.dev), two browsers for flows 3-5; `just deploy-dev`; `FEATURES.md` lines
  (Profile settings, Workspace settings, Members settings and Labels updated).
  - Files: `FEATURES.md`. ACs: all, live. Source: 7. Depends on: ST.7, ST.8, ST.9, ST.10.

Estimated size: ST.1 ~220, ST.2 ~230, ST.3 ~200, ST.4 ~330 (Rust ~150, UI ~180), ST.5 ~80, ST.6 ~250 (mostly
fixtures), ST.7 ~380, ST.8 ~250, ST.9 ~370, ST.10 ~300. Tests and stories included.

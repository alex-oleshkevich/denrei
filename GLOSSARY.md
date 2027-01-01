# Glossary

The words Denrei uses for its domain. Code, schema, API, UI and docs use them with these meanings
only. A new term goes here before a schema or code uses it.

**Workspace**
: The team: one tenant of Denrei, with its members, projects, agents and its Wiki. A user can belong to
  many workspaces. There is no separate Team entity; "team" in the UI or in talk means the
  workspace. Addressed by its slug in URLs: `/<workspace-slug>/…`.

**User**
: A person, agent or service account. A person signs in with email and
  password, through Clerk, or is the local owner in no-auth mode.

**Service account**
: An identity that records activity for an integration. It has no sign-in credentials and belongs to no workspace.

**Member**
: A user in a workspace. A person has one role; an agent has none, only labels. A member who leaves or is removed keeps the record,
  marked as removed.

**Erased account**
: The account of a person who deleted it. The record stays, so their work keeps an author, named
  "Deleted user", but it holds no personal data and nobody can sign in to it.

**Invitation**
: An offer, sent by email, for someone without an account in the workspace to join it with a
  role. It expires after 7 days; an admin can resend it (new link, new expiry) or revoke it.
  Accepting it makes the user a member.

**Role**
: What a member can do in a workspace: `owner`, `admin` or `member`. Every member sees every project.

**Owner**
: The role of the user who created the workspace: full control, including deleting the
  workspace. A workspace always has at least one owner.

**Project**
: One product inside a workspace, never one part of a product. It owns its statuses, labels,
  issue key prefix (`DEN`), epics, apps, releases and pages. Every issue is in exactly one project.
  Linear's "team" maps to a project.

**Overview**
: A page an agent writes as a title and a list of blocks: one for the workspace, the first page,
  and one for each project. A loop chooses the agent, how often it writes and what about. A project
  whose Overview has no loop of its own is written by the workspace Overview's loop. Denrei
  puts what waits for the reader, work to review and agents that ask, right after the title, and
  the workspace page lists the title of each project's page.
  _Avoid_: inbox, home, dashboard

**Block**
: One part of the Overview: a list of short linked rows, or a list of goals, pull requests or
  releases by id.
  Denrei shows their current names and states.

**App**
: One part of a product, such as `server`, `ios` or `cli`, inside one project. An issue affects
  any number of apps.
  _Avoid_: component, module

**Release**
: A plan of the issues and app versions that ship together, inside one project. It has a
  version, an optional name and target date, and a release status. Denrei records that it was released;
  it does not run the release.
  _Avoid_: milestone

**Release status**
: Where a release stands, with a name each project owns. A new project has Planned, Code freeze,
  Staging, Released and Canceled.

**Release stage**
: The category of a release status: Planning, Stabilizing, Released or Canceled. A released or
  canceled release is frozen: no issue joins it, and its apps and versions do not change. A
  Stabilizing release is locked: only a person adds to it or changes its version and apps.

**Late fix**
: An issue that a person adds to a locked release after confirming it, with an optional reason.

**Environment**
: A place where the code of a project runs, such as Staging. A **preview** is an environment for
  one pull request.
  _Avoid_: stage, target

**Secret**
: A named credential owned by one project. Its optional environment scope can select one exact
  environment, match environments by a wildcard, or cover all previews. The scope applies to the
  Secret. A Runner or session is never bound to an environment.

**Secret provider**
: A workspace connection to a service that supplies values for project Secrets.

**Secret delivery mode**
: Direct gives the session the Secret value. Proxy gives the session a placeholder that the proxy
  replaces with the Secret value in outbound HTTPS headers only for allowed hosts.

**Deployment**
: One attempt to put a commit in an environment. Denrei records what it is told; it does not
  deploy. It is not a delivery: it never changes the version of an app in a release.
  _Avoid_: deploy (as a noun), rollout

**Delivery status**
: Where one app of a release stands, with a name each app owns. Its category is Pending, Active,
  Live or Failed. A new app has the web preset or the app store preset. Releasing a release moves
  its apps to Live, and a changed app version returns that app to Pending.

**Live version**
: The version of an app that is live now: the version row with the latest release date, then the
  latest creation time. An app that goes live in a release, by a report or by releasing, adds one.
  _Avoid_: current version, shipped version

**Version scheme**
: A project setting that suggests the versions of new releases and apps: None, SemVer or CalVer.
  A scheme suggests a version; it never enforces one.

**Epic**
: A set of issues toward one goal, inside a project. An issue is in at most one epic.
  It has a title, a description, a lead, a start date, a target date and a color.

**Epic state**
: Where an epic stands, derived from its issues: `planned`, `in_progress` or `done`. Nobody sets
  it by hand. Canceled and duplicate issues do not count toward its state or its progress.
  _Avoid_: epic status

**Issue**
: A unit of work of one type, `bug` or `task`. Its key is `<PROJECT_KEY>-<n>`, for example
  `DEN-12`.

**Issue type**
: The kind of work an issue is: `bug` or `task`. Every issue has exactly one. Labels hold every
  other way to classify issues.
  _Avoid_: kind, category

**Code host**
: A GitHub user or organization account connected to a workspace through a GitHub App installation.

**Repository**
: A Git repository on a connected code host. Its path is the current owner and repository name.
  It belongs to at most one project, whose Builders can clone it and push to it.

**Runner copy**
: The bare Git repository that a Runner keeps for one session and one repository. The agent clones from
  it and pushes to it, and the Runner passes each push on to the code host with its owner's Git login.

**Pull request**
: A proposed change in a repository. Denrei links it to each issue whose key appears in its title.

**Checks**
: The combined result of the CI checks for a pull request's current head commit.

**Status**
: A named step in a project's workflow, such as "In Progress". It has a category (`backlog`,
  `unstarted`, `started`, `completed`, `canceled` or `duplicate`) that tells what the step means.
  Every issue has exactly one.

**Label**
: A colored tag on issues, owned by the workspace or by one project. An issue can have many.

**Relation**
: A typed link between two issues: one `blocks` the other (seen from the other side as
  `blocked by`), the two are `related`, or one is a `duplicate` of the other.
  _Avoid_: link, dependency

**Todo**
: One step of work on an issue, kept as its own record with a state. Not a checkbox in the
  description.
  _Avoid_: task, checklist item

**Acceptance criterion**
: A condition an issue must meet, kept as its own record in the issue's ordered list. Its
  status is `open`, `passed` or `failed`. People and agents set the status; an agent sets it
  when it checks its work on a running app. While one is open or failed, an agent cannot move
  the issue to In Review or a completed status, unless the project turns that off. People, the
  REST API and a pull request merge are not blocked. An API key cannot change that switch.
  _Avoid_: requirement, AC item

**Evidence**
: The proof on a passed acceptance criterion: a comment of the same issue that says what was run and
  seen. One comment can prove several criteria. The link goes away when the criterion leaves passed
  and hides while the comment is in the trash; the comment itself stays.
  _Avoid_: proof, attachment

**Comment**
: A message on an issue or a release, with one level of replies.

**Reaction**
: An emoji a user puts on a comment. A user gives each emoji once per comment.

**File**
: An uploaded attachment on an issue, a comment or a page.

**Reference**
: A file or link with a one-line summary, attached to an issue as context for people and agents.
  One reference can attach to several issues; removing the last attachment deletes it.

**Page**
: A markdown document in a project or in the Wiki, with a title and an optional emoji icon. A page
  may sit under another page of the same home, and pages link to each other. Every member and
  agent can read and edit every page. A trashed page is deleted after 30 days.
  _Avoid_: doc, document, note

**Page document**
: The shared Yjs document of a page that people edit together. It is kept while the page was edited
  recently. The page's markdown body stays its text.

**Subpage**
: A page under another page, its parent, in the same home. Pages under one parent keep the order
  people give them. Trashing, restoring, deleting or moving a page takes its subpages with it.
  _Avoid_: child page, nested page

**Wiki**
: The pages of the workspace that belong to no project.

**Home**
: Where a page lives: one project or the Wiki. Moving a page changes its home and that of its
  subpages, nothing else.

**Link**
: A `[[kind:id]]` token in a page, issue description or comment that points at a page, issue or
  epic and shows as a chip. Not a Relation.
  _Avoid_: wikilink, backlink (say "Linked from")

**Activity**
: The append-only record of every change: the actor (a user; an agent is a user) and, for agent
  actions, the human it acted for (`on_behalf_of`), when, and what changed. The issue feed shows
  it.
  _Avoid_: history, audit log

**Command**
: An action a person can run, defined once and offered in the command palette (`⌘K`), by its
  shortcut, in the shortcut sheet and in context menus.
  _Avoid_: action, menu item

**Agent**
: A workspace member that takes delegated issues. A member creates an Assistant or a Builder
  in Settings → Agents and is accountable for its work.

**Assistant**
: An agent that Denrei runs on the server through an AI provider. It needs no Runner.

**AI provider**
: A workspace connection to a service that runs a model for an Assistant.

**Search provider**
: A workspace connection to a paid web search service (Exa or Brave Search). Owners and admins
  add one; one is the default.

**Web search**
: One search that an agent runs through the default search provider, recorded with the caller and
  the cost, never the query.

**Search limit**
: The most a workspace's web searches may cost in one calendar month (UTC). Owners and admins set
  it; without one nothing stops.

**Builder**
: An agent that works on code through a Runner. It can have at most one Runner.

**Runner**
: A program on a person's machine that signs in as one Builder of one workspace through OAuth,
  speaks Denrei's runner protocol over one outbound connection, and starts the agent with the
  runner's permissions and environment. To isolate the runner and its sessions from the host,
  run the whole runner in a container or VM. Sessions on the same runner share access to its files.

**Runner label**
: A `key=value` pair on a runner. The runner sends its machine's `os` and `arch`, `sandbox=host` for compatibility, and any
  `--label key=value` flags. Members filter runners by label. An agent has no role. Settings →
  Agents shows each agent's labels, taken from its runners.

**Agent state**
: What an agent does now: `starting`, `idle`, `working`, `asking` or `disconnected`. The server
  derives a Builder's state from its runner's connection and sessions and keeps it in memory only.
  _Avoid_: status (a runner row's `status` is only online or disconnected)

**Agent options**
: The models and efforts a Builder's runner reports in `runner/options`, kept in memory while the runner
  is connected. The runner default has the efforts of the agent's default model. The list of an
  open session replaces the default for that session.
  _Avoid_: capabilities (ACP's word for protocol features)

**Delegate**
: The agent an issue is handed to. The assignee stays a person.

**Connection**
: One grant of MCP access: which program (OAuth client or API key), acting as which member
  (person or agent), approved by which person, in which workspace, for all projects or for chosen
  ones. Revocable.

**API key**
: A long-lived secret for one Connection, created in Settings, shown once.

**MCP server**
: An external MCP server whose tools agents use through the runner. A member adds it in Settings,
  with a handle, a URL and none, OAuth or secret headers as auth. It is available in all projects
  or in chosen ones. Not Denrei's own `/mcp` endpoint.

**Agent memory**
: A one-sentence decision, constraint, user need, metric, risk or open question about a project,
  with its source. Agents record and replace them through MCP; people read and delete them. A
  newer memory can replace one; the replaced one stays in the history. Pinned memories and
  decisions go into agent prompts. _Avoid_: fact, note

**Context window**
: How much of an agent's working memory a session has used, as tokens used of the model's
  maximum.

**Session**
: A chat between the workspace's members and one agent. It keeps the agent, model and effort
  it started with. A Builder clones its project's repositories as needed in a private folder
  under `DIR/sessions/<uuid>` in the runner's working directory. Every member can read it, prompt, answer and
  stop it. It closes after the workspace's inactivity limit (3 days by default), except
  while a message waits for a runner; a closed session is read-only.
  _Avoid_: run, job, thread, conversation

**Session status**
: Where a session stands: `idle` (no prompt in flight), `running` (a prompt in flight), `asking`
  (a question is open and no turn runs), `error` (the last prompt failed) or `closed`. While its runner is
  offline, an idle or running session shows "Offline", which is not a status.
  _Avoid_: state

**Session entry**
: One item of a session's chat: a prompt, a reply, a thought, a tool call, a question, an error,
  a model or effort change, or a stop.

**Session step**
: One item of the list that the agent keeps of its own work in a session, with its state:
  pending, in progress or done. The agent writes the list; members read it under "Steps" in the
  session sidebar. It is not an issue's Todo.
  _Avoid_: todo, plan

**Spend**
: The tokens, cached tokens and cost at API prices that all sessions of one issue used, closed
  ones too. The cost is partial when a session with tokens reported none.
  _Avoid_: usage, budget

**Waiting message**
: A prompt a member sent that the agent has not taken yet. It waits above the message box; any
  member can steer it now, edit, move or remove it. _Avoid_: queued prompt (in the UI)

**Steer**
: Send a message into the agent's running turn, which the agent reads at its next step.
  _Avoid_: interrupt

**Held queue**
: The waiting messages of a session after a member stops its turn. None reaches the agent until a member sends a message, sends one now, or chooses Send waiting messages.

**Tool call**
: One action the agent took in a session, such as reading a file, editing, searching or running a
  command, with its output. Denrei keeps up to 1 MiB of output per tool call.

**Question**
: What an agent asks a person in a session, with the choices it offers, if any. The next message
  that a person sends to the session answers it.
  _Avoid_: approval, permission request

**Assistant page**
: The chat page at `/assistant`. Each chat starts an ordinary session with the chosen agent and
  shows in Sessions.
  _Avoid_: bot, copilot

**Quota**
: A usage limit of the agent account a runner signs in with, over a time window such as 5 hours
  or a week. It resets at a set time. It belongs to the runner's account, not to a session.

**Loop**
: Written instructions that an agent runs on a schedule. A loop has an owner, an agent, an optional
  project, a recurrence and an on or off state. Each due time opens a new session.

**Loop run**
: A session that a loop opened, on its schedule or with "Run now". The session's `loop_id` links it
  to the loop; the loop's owner is the session's starter.

**Recurrence**
: When a loop runs: an RRULE (RFC 5545) with a start date, in the workspace timezone. The shortest
  gap between runs is one hour.

**Plan**
: A draft of a feature that a person and an agent write together: epics with their issues, before any
  of them is in a project. Creating a plan makes the real epics and issues; the plan stays and links
  to them. It has one agent session for its chat, or none.
  _Avoid_: roadmap, milestone

**Draft epic, draft issue**
: An epic or issue that is only in a plan. It has no key and no status. A draft issue is in Now, which
  creating the plan makes real, or in Later, which stays in the plan.

**Board page**
: One canvas of a plan's board, with a name, such as "Flow" or "Old ideas". A board has at least one.
  _Avoid_: page, which is a wiki page

**Plan fact**
: One sentence a plan rests on: a decision, a constraint, a user need, a metric, a risk or an open
  question. It can name the chat message or web page it came from. It stays in the plan, unlike a
  memory, which agents read in every session of the project.
  _Avoid_: note, memory

**Round**
: At most five questions with ready answers that the agent of a plan's chat asks at once. A person
  answers them one at a time above the message box, and each answer turns its question into a
  decision. A plan has one round at a time. "Grill me" asks the agent for rounds before it drafts.
  _Avoid_: survey, form

**Mockup**
: A drawing of one screen for a phone, tablet or desktop, with a key such as MCK-12. It is made of
  design components or is an HTML page. It has versions, and agents build from the approved one.
  _Avoid_: wireframe, prototype

**Design component**
: A part that can be put on a mockup: one from the component library, or one that a person or agent
  made for the project from a selection.

**Webhook**
: An https address of another service, set up by an owner or admin, that Denrei sends chosen events to
  as signed JSON. It belongs to a workspace and covers all or picked projects. Webhooks that Denrei
  receives, such as GitHub's, are called incoming webhooks.

**Event**
: The public name of a change, such as `issue.status_changed` or `deployment.succeeded`, that a webhook
  subscribes to.

**Delivery**
: One event sent to one webhook, with its attempts and result. It is kept for 7 days.

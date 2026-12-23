# Features

✅ built · 🚧 building · 📋 planned · 💤 deferred

## Accounts and sign-in

- ✅ Sign-in modes: none, password, Clerk
- ✅ Register, sign in, sign out, password reset
- 📋 Block lookalike Unicode emails
- 📋 Harden Clerk key checks and the reset-page referrer
- 📋 Email verification, social sign-in, API tokens

## Workspaces and members

- ✅ Create a workspace
- ✅ Members list and add member
- ✅ Invitations by email and accept link
- ✅ Workspace setting for how many idle days close a session

## Projects

- ✅ Create a project, sidebar project tree
- ✅ Project sections: Issues, Epics, Pages, Sessions, Settings
- ✅ Project settings
- ✅ Delete a project: owners and admins, by typing its name, permanent (plan `docs/plans/project-delete.md`)
- ✅ Project epics: Epic group on the issue, Epics section, adding existing issues and creating new ones from the epic page
- ✅ Pages and Wiki: pages in each project and a workspace Wiki, links and Linked from, epic pages, trash and favorites, MCP page tools (plan `docs/plans/pages.md`)
- ✅ List parity: shared project header, tabs and filters on issues, epics and pages, epic progress ring, delegate avatar (plan `docs/plans/list-parity.md`)
- ✅ Shell header: one header in the workspace shell with crumbs, a page crumb menu and Go to page (plan `docs/plans/shell-header.md`)
- ✅ Full-width pages: a per-page "Full width" switch in the page menu
- ✅ Duplicate page: a "Duplicate" item in the page menu and ⌘K copies a page beside the original as "<title> (copy)" and opens it; MCP `page_duplicate`
- ✅ Page nesting: subpages in a tree, ancestor crumbs, drag to move (plan `docs/plans/page-nesting.md`)
- 🚧 Apps: apps in Project settings, each with its live version
- 🚧 Releases: releases with stages, readiness and a release page, and at most one release on an issue
- 📋 Version scheme: None, SemVer or CalVer suggestions for release and app versions
- 💤 Page history, live co-editing and inline comments on pages

## Issues

- ✅ Issue list grouped by status, create dialog, issue page, peek, property pickers, keyboard navigation
- 🚧 Delegate an issue to an agent from the create dialog, an issue row in the list and a board card's right-click menu
- ✅ Issue type and reporter
- ✅ Previous and next issue, issue menu
- ✅ Soft delete with restore and 30-day purge
- ✅ Per-project statuses
- ✅ Workflow statuses Testing and In Review after In Progress, with a status icon that fills by step; agents stop at In Review and a person sets Done
- ✅ Rich issue description: markdown editor with slash menu, @ mentions and # issue references, chips in the peek
- ✅ Rich body editor: media blocks (image, video, audio, file), code blocks with highlighting, callout, collapsible, table, block handle, mermaid diagrams
- ✅ Rich body editor: embeds (YouTube, Vimeo, Loom, Figma), image lightbox on click
- ✅ Rich comment editor
- ✅ Activity and comments, with replies, reactions and file attachments
- ✅ Labels: create from picker, merge, archive
- ✅ Acceptance criteria: an ordered list on each issue, each open, passed or failed; people add, edit, reorder, mark and delete them on the issue page and in the peek by mouse, V/X/O keys and Cmd+K; agents use `issue_get`, `issue_create` and `criteria_update`
- ✅ Require passed criteria: agents cannot move an issue to In Review or Done while a criterion is open or failed; a project setting turns it off
- 🚧 Soft delete for epics, comments and labels, with a Trashed tab on every list: pages have it, the other lists do not yet
- 📋 Cost
- ✅ Board view and list/board switch, drag between status or label columns, keyboard move with M, undo toast
- ✅ Sub-issues
- ✅ Relations: blocks, blocked by, related, duplicate
- ✅ Media and files: uploads, signed downloads, cleanup sweep, local disk; S3 storage planned
- 📋 Due date with the kit date picker
- ✅ References and Mentioned in on the issue page
- 📋 Notifications: header bell and Inbox
- 🚧 Git integration, basic
- ✅ Close on PR merge: when the last open pull request linked to an issue merges, the issue moves to Done; a project setting turns it off

## Settings

- ✅ Workspace settings
- ✅ Members settings
- ✅ API keys: personal read or write keys, list and revoke
- ✅ Agents list with Remove

## Agents

- ✅ OAuth for agents: client registration, consent, rotating tokens
- ✅ MCP endpoint: project, issue, comment, epic, label, page, relation and memory tools
- ✅ MCP list tools take a limit and a cursor and return `next_cursor`
- ✅ Device login and `denrei token` for CLI agents
- ✅ Runner: stream replies, thoughts and tool calls from a trusted local ACP command by default or from a hardened container with `--sandbox docker`. Session files live in `sessions/<uuid>` under the current directory or the directory set by `--workspace`.
- ✅ Runner sign-in: add agents in Settings → Agents, `denrei-runner login` with OAuth and "Act as", paste the failed page's address into the terminal when the browser is on another device, one runner per agent, delete or revoke stops it at once
- ✅ Runner releases: pushing a `denrei-runner-vX.Y.Z` tag publishes Linux and macOS binaries for x86_64 and ARM64, a shell installer and SHA-256 checksums on GitHub
- ✅ Agent images: Dockerfiles for Claude Code and Codex in `images/`, built with `just agent-image <agent> <adapter version>`
- ✅ MCP add-ons: epics, relations, ready filter, issue epic and parent
- ✅ Connection project limits: a key, OAuth or device login can be limited to chosen projects, set on the consent screens and the New API key dialog and edited in Settings (plan `docs/plans/connection-projects.md`); one project picker and a "Can make changes" switch
- ✅ Per-project MCP URL: `/mcp/<KEY>` limits every call to that project and gets its own sign-in, so agents on one machine keep separate projects
- 🚧 MCP servers for agents: members add external MCP servers to a workspace with no auth, headers or OAuth sign-in (refreshed and revoked by Denrei, credentials encrypted), choose which projects and tools agents get, and runners hand them to agents; Denrei lists each server's tools on add, Refresh and nightly; Settings → MCP servers pages
- ✅ Agent memories: project decisions agents record through MCP tools; people read, filter and delete them on a settings page
- ✅ Denrei agent skill: `resources/agent-skill/denrei`, installable with apm (plan `docs/plans/agent-skill.md`)
- 🚧 Sessions: the Sessions list, project Sessions tab, New session composer with attachments (images up to 5 MiB), session page with chat, grouped tool calls that expand to show commands and output, aside and dock, mentions that start sessions, close after idle days, live updates (plan `docs/plans/session-mockups.md`)
- 🚧 Sessions: send to the queue or steer into the running turn; steer, edit, move and remove waiting messages; stop a running turn
- ✅ Loops: a workspace page where an agent runs written instructions on a schedule, with a Repeat picker, a workspace timezone, Run now, duplicate, and run history as sessions
- 🚧 Sessions: choose the model and effort reported by the connected runner or restore the agent defaults
- 🚧 Sessions: report per-turn usage, context, cost, active time and runner quota windows
- ✅ Serve the agent skill from each instance: MCP instructions, skills over MCP and a `/.well-known/agent-skills` index
- ✅ Redesigned Connect an agent page with steps for each client

## Navigation and commands

- ✅ Sidebar with project tree
- ✅ Command palette (Cmd+K) and hotkeys
- ✅ Command registry: actions and hotkeys defined once and offered in ⌘K, the `?` sheet, the "···" menus and right-click menus on issue, epic and page rows; epic, page, session and shell actions (switch workspace, sidebar) are commands; "New …" commands work from every screen
- ✅ ⌘K searches issues, epics, pages, projects, sessions and settings
- ✅ Theme setting on Profile (light, dark or system)
- ✅ Connect an agent page
- 📋 Inbox page (placeholder)

## Live sync

- ✅ Socket endpoint, change counter, hub, client layer into TanStack DB
- 📋 End-to-end check with one model in two tabs
- 📋 Ephemeral messages: presence, typing, agent activity
- 📋 Fix: a split sync id confirms only on its last part

## Platform

- ✅ Single binary serving API and SPA
- ✅ Light and dark themes from one token set
- ✅ SMTP mail, local MailHog; prod mail through Resend
- ✅ Dev deploy to dev.denrei.dev
- ✅ Prod deploy to denrei.dev, DNS in Terraform
- ✅ Public site at denrei.dev with the landing page, privacy policy and terms
- ✅ Google sign-in published and brand-verified
- ✅ Daily scheduler (purge of deleted issues and pages)
- ✅ Queue worker on dev and prod
- 📋 Theme tokens on first paint
- 📋 Content-Security-Policy for SPA and API
- 📋 Dark-mode axe checks in stories
- ✅ CI: a GitHub workflow runs `just verify` on every push, then deploys main to production
- 📋 Focus the first invalid field after a failed submit

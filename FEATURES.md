# Features

✅ built (on `main` unless a branch is named) · 🚧 building · 📋 planned · 💤 deferred

## Accounts and sign-in

- ✅ Sign-in modes: none, password, Clerk (dn-ylo)
- ✅ Register, sign in, sign out, password reset (dn-ylo)
- 📋 Block lookalike Unicode emails (dn-ylo.26)
- 📋 Harden Clerk key checks and the reset-page referrer (dn-ylo.19)
- 📋 Email verification, invites, social sign-in, API tokens (dn-ylo.12)

## Workspaces and members

- ✅ Create a workspace (dn-ylo)
- ✅ Members list and add member (dn-ylo)
- ✅ Invitations by email and accept link (dn-ylo)

## Projects

- ✅ Create a project, sidebar project tree
- ✅ Project sections: Issues, Epics, Pages, Settings (Pages is a placeholder)
- ✅ Project settings
- ✅ Delete a project: owners and admins, by typing its name, permanent (plan `docs/plans/project-delete.md`)
- ✅ Project epics: Epic group on the issue, Epics section, adding existing issues and creating new ones from the epic page (on `issues/10-epics`, dn-0rv)
- 🚧 Pages and Wiki: nested linked pages in each project and a workspace Wiki, links and Linked from, epic pages, MCP page tools (plan `docs/plans/pages.md`, dn-bpa, dn-8vf, dn-nr0, dn-uh4)
- ✅ List parity: shared project header, tabs and filters on issues, epics and pages, epic progress ring, delegate avatar (plan `docs/plans/list-parity.md`)
- 📋 Shell header: one header in the workspace shell; issue position, project and epic marks in crumbs, page crumb menu, Go to page and details toggle (plan `docs/plans/shell-header.md`, dn-dof)
- ✅ Full-width pages: a per-page "Full width" switch in the page menu
- ✅ Duplicate page: a "Duplicate" item in the page menu and ⌘K copies a page beside the original as "<title> (copy)" and opens it; MCP `page_duplicate`
- 📋 Page nesting: subpages in the prototype's tree, ancestor crumbs, subpage chips; replaces the index page (plan `docs/plans/page-nesting.md`, dn-hhnz)
- 📋 Releases: Release group on the issue, release detail (branch `issues/11-releases`, dn-xne)

## Issues

- ✅ Issue list grouped by status, create dialog, issue page, peek, property pickers, keyboard navigation (on `issues/01-core`, dn-h4b)
- ✅ Issue type and reporter (on `issues/01-core`, dn-h4b)
- ✅ Previous and next issue, issue menu (on `issues/01-core`, dn-h4b)
- ✅ Soft delete with restore and 30-day purge (on `issues/01-core`, dn-h4b)
- ✅ Per-project statuses (on `issues/01-core`, dn-h4b)
- ✅ Issue data model for later epics (activity, comments, labels, relations, files) (on `issues/01-core`, dn-h4b)
- ✅ Rich issue description: markdown editor with slash menu, @ mentions and # issue references, chips in the peek (on `issues/02-editor`, dn-667)
- ✅ Rich body editor: media blocks (image, video, audio, file), code blocks with highlighting, callout, collapsible, table, block handle (on `issues/02-editor`, dn-667)
- ✅ Rich body editor: embeds (YouTube, Vimeo, Loom, Figma), image lightbox on click (on `issues/02-editor`, dn-667)
- 📋 Rich comment editor (dn-10v)
- ✅ Activity and comments, with replies, reactions and file attachments (on `issues/03-activity`, dn-9d1)
- ✅ Labels: create from picker, merge, archive (on `issues/04-labels`, dn-ecd)
- 📋 Cost (branch `issues/05-cost`, dn-810)
- ✅ Board view and list/board switch, drag between status or label columns, keyboard move with M, undo toast (on `issues/06-board`, dn-m6i)
- ✅ Sub-issues (branch `issues/02-editor`, dn-791)
- ✅ Relations: blocks, blocked by, related, duplicate (on `issues/08-relations`, dn-3aj)
- ✅ Media and files: uploads, signed downloads, cleanup sweep, local disk; S3 storage planned (on `issues/09-files`, dn-of6)
- 📋 Due date with the kit date picker from project epics (branch `issues/12-due-date`, dn-2ou)
- ✅ References and Mentioned in on the issue page (on `issues/13-references`, dn-k1f)
- 📋 Notifications: header bell and Inbox (branch `issues/14-notifications`, dn-4fm)
- 💤 Git integration (dn-a6c)

## Settings

- ✅ Workspace settings
- ✅ Members settings (dn-ylo)
- 📋 Preferences: theme light, dark or system (dn-ylo.20)
- ✅ API keys: personal read or write keys, list and revoke (on `issues/02-editor`, dn-vn7)
- ✅ Agents list with Remove (on `issues/02-editor`, dn-vn7)

## Agents

- ✅ OAuth for agents: client registration, consent, rotating tokens (on `issues/02-editor`, dn-vn7)
- ✅ MCP endpoint: project, issue and comment tools (on `issues/02-editor`, dn-vn7)
- ✅ Device login and `denrei token` for CLI agents (on `issues/02-editor`, dn-vn7.9)
- 🚧 Runner: spawn an ACP agent, live agent state on Settings -> Runners (dn-dmp)
- ✅ MCP add-ons: epics, relations, ready filter, issue epic and parent (dn-1ib)
- ✅ Connection project limits: a key, OAuth or device login can be limited to chosen projects, set on the consent screens and the New API key dialog and edited in Settings (plan `docs/plans/connection-projects.md`)
- ✅ Agent memories: project decisions agents record through MCP tools; people read, filter and delete them on a settings page (dn-1ib)
- 🚧 Sessions: a Sessions list, a composer that starts a session, and a session page with the chat and a sidebar for status, context, quotas, usage and the agent's steps; Storybook mockup first, backend after approval (plan docs/plans/session-mockups.md, dn-381)

## Navigation and commands

- ✅ Sidebar with project tree
- ✅ Command palette (Cmd+K) and hotkeys
- ✅ ⌘K searches issues, epics, pages, projects, sessions and settings
- ✅ Theme setting on Profile (light, dark or system)
- 📋 Inbox page (placeholder) (dn-4fm)
- 📋 My issues, Views, Profile pages (placeholders) (no bead)

## Live sync

- ✅ Socket endpoint, change counter, hub, client layer into TanStack DB (dn-th4)
- 📋 End-to-end check with one model in two tabs (dn-th4.4)
- 📋 Ephemeral messages: presence, typing, agent activity (dn-th4.5)
- 📋 Fix: a split sync id confirms only on its last part (dn-th4.6)

## Platform

- ✅ Single binary serving API and SPA (dn-ylo)
- ✅ Light and dark themes from one token set (dn-ylo)
- ✅ SMTP mail, local MailHog (dn-ylo)
- ✅ Dev deploy to dev.denrei.dev
- ✅ Prod deploy to denrei.dev, DNS in Terraform
- ✅ Public site at denrei.dev with the landing page, privacy policy and terms
- ✅ Google sign-in published and brand-verified
- ✅ Daily scheduler (purge of deleted issues) (on `issues/01-core`, dn-h4b)
- 📋 Theme tokens on first paint (dn-ylo.15)
- 📋 Content-Security-Policy for SPA and API (dn-ylo.27)
- 📋 Interaction speed checks (Perf stories) (dn-ylo.24)
- 📋 Dark-mode axe checks in stories (dn-ylo.14)
- 📋 CI running `just verify` (dn-ylo.7)
- 📋 Focus the first invalid field after a failed submit (dn-ylo.21)

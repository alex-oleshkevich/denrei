# Glossary

The words Denrei uses for its domain. Code, schema, API, UI and docs use them with these meanings
only. A new term goes here before a schema or code uses it.

**Workspace**
: The team: one tenant of Denrei, with its members, projects and agents. A user can belong to
  many workspaces. There is no separate Team entity; "team" in the UI or in talk means the
  workspace. Addressed by its slug in URLs: `/<workspace-slug>/…`.

**User**
: A person with an account. Signs in with email and password, through Clerk, or is the local
  owner in no-auth mode.

**Member**
: A user in a workspace, with one role. A member who leaves or is removed keeps the record,
  marked as removed.

**Invitation**
: An offer, sent by email, for someone without an account in the workspace to join it with a
  role. It expires after 7 days; an admin can resend it (new link, new expiry) or revoke it.
  Accepting it makes the user a member.

**Role**
: What a member can do in a workspace: `owner`, `admin`, `member` or `guest`. A guest sees only
  the projects they are given.

**Owner**
: The role of the user who created the workspace: full control, including deleting the
  workspace. A workspace always has at least one owner.

**Project**
: A classic project inside a workspace. It owns its statuses, labels, issue key prefix (`DEN`),
  releases and pages. Linear's "team" maps to a project.

**Epic**
: A set of issues toward one goal, inside a project. An issue is in at most one epic.

**Issue**
: A unit of work of one type, `bug` or `task`. Its key is `<PROJECT_KEY>-<n>`, for example
  `DEN-12`.

**Agent**
: An AI agent that works as a teammate: an external app that works through the API and MCP, and
  takes issues delegated to it. The human who delegates stays accountable.

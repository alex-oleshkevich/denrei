# Auth: none, password or Clerk

Original spec sections: §5. Section numbers (§) in this file keep the original spec numbering; see the map in `README.md`.

## 5. Auth (none, password or Clerk)

```mermaid
flowchart LR
  R[HTTP request] --> M{auth middleware}
  M -->|Bearer dr_ token| T[API token store]
  M -->|AUTH_MODE=password| S[session cookie]
  M -->|AUTH_MODE=clerk| C[Clerk session JWT verify via JWKS]
  M -->|AUTH_MODE=none| N[local principal]
  T --> P[Principal]
  S --> P
  C --> P
  N --> P
  P --> A[authz: membership + role + project access]
```

- `AUTH_MODE` is `none` (default), `password` or `clerk`. A chain of Laravel Rust guards: API token, then the mode's guard: `password` (the framework session guard), `clerk` (networkless JWT verification against Clerk's JWKS) or `none`. See the `docs/stack/backend.md`.
- **API tokens are independent of the provider** (agents, MCP, CI, CLI work identically in both modes).
- Workspaces, memberships, roles live in **our DB** (not Clerk Organizations) so every mode has identical features; Clerk supplies identity only (`external_id`, email, name, avatar).
- `none` mode: single local owner auto-created; optional multiple local users selectable in UI (dev/demo). Refuses to bind non-loopback addresses unless `--insecure-public` is passed. In every mode, `serve` also refuses them when `APP_ENV` is `local` or `testing` or `APP_DEBUG=true`.
- Frontend: `AuthAdapter` interface (`getToken`, `signOut`) with a Clerk adapter and a cookie-session adapter (`none` and `password` modes); chosen from `/api/config` at boot.
- `password` mode: sign up and sign in with email and password; forgot and reset password through the framework's `Passwords<User>` (reset links go to the log when no mail is set up; `denrei user:password <email>` sets one from the console). Sign-in and reset are rate-limited: after 5 failed tries for one email, or 20 sign-ins in a minute from one client, 429. `AUTH_SIGNUP=closed` refuses new accounts and hides the sign-up link.
- **Every new account gets its own workspace.** Right after sign-up (any mode; on first boot for the `none` owner) the user names the workspace, prefilled from their name, with a slug derived from it and editable. Submitting creates the workspace and the user's `owner` membership in one transaction. An account without a workspace always lands on this step. Joining another workspace is by invite.
- `/api/config` returns `{ auth_mode, signup_open }`; the SPA picks its `AuthAdapter` from it.

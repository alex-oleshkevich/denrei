# Auth: Clerk or none

Original spec sections: §5. Section numbers (§) in this file keep the original spec numbering; see the map in `README.md`.

## 5. Auth (Clerk or none)

```mermaid
flowchart LR
  R[HTTP request] --> M{auth middleware}
  M -->|Bearer dr_ token| T[API token store]
  M -->|AUTH_MODE=clerk| C[Clerk session JWT verify via JWKS]
  M -->|AUTH_MODE=none| N[local principal]
  T --> P[Principal]
  C --> P
  N --> P
  P --> A[authz: membership + role + project access]
```

- A chain of Laravel Rust `RequestGuard`s: API token, then `clerk` (networkless JWT verification against Clerk's JWKS) or `none`. See the `tech-stack` skill, backend.md.
- **API tokens are independent of the provider** (agents, MCP, CI, CLI work identically in both modes).
- Workspaces, memberships, roles live in **our DB** (not Clerk Organizations) so `none` mode has identical features; Clerk supplies identity only (`external_id`, email, name, avatar).
- `none` mode: single local owner auto-created; optional multiple local users selectable in UI (dev/demo). Refuses to bind non-loopback addresses unless `--insecure-public` is passed.
- Frontend: `AuthAdapter` interface (`useCurrentUser`, `getToken`, `signOut`) with `ClerkAdapter` and `NoAuthAdapter`; chosen from `/api/config` at boot.

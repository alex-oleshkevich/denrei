# Open decisions

Original spec sections: §8. Section numbers (§) in this file keep the original spec numbering; see the map in `README.md`.

---

## 8. Open decisions
1. **"Workspace" / "branch" in project meta** — does "workspace" mean the agent's local checkout path (assumed above), or something else?
2. **Epic as entity vs issue type** — settled 2026-12-05: Epic is a separate entity inside a project, and its state is derived from its issues (`issues-and-epics.md` §4.4). Issue type is `bug` or `task` only.
3. **Multi-app releases** — a release covers one or more apps (§4.8). Keep, or restrict to one app per release?
4. **Page storage format** — markdown canonical (agent/Obsidian friendly, slight loss of exotic blocks) vs ProseMirror JSON canonical (lossless editor, Rust-side markdown conversion needed for MCP).
5. **Real-time co-editing of pages** — Yjs needs a collaboration server (Hocuspocus is Node); Rust-native options (`yrs`) need a spike. Spec assumes single-editor + conflict detection until P2.
6. **Deployment target** — self-hosted single team, or multi-tenant SaaS? Affects tenancy isolation, billing, and whether `none` auth is a first-class prod mode.
7. **Third-party providers in-process?** Spec: third parties integrate only over the network (apps, API, webhooks, signals); compiled-in Rust providers are first-party only. Alternative: out-of-process plugins (e.g. hashicorp/go-plugin or WASM) so others can ship VCS/CI/chat adapters into self-hosted instances.
8. **Chat priority** — which of Slack / Discord / Telegram ships first?

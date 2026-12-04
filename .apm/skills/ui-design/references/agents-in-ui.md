# Agents in the UI

Original design sections: §9. Section numbers (§) keep the original numbering; see the map in `SKILL.md`.

## 9. Agents in the UI [L: AIG, ours]
- **Disclose**: agent avatars carry an agent badge everywhere (pickers, activity, mentions, chat).
- **Delegation display**: the property row shows `Assignee` (human) and `Agent` (delegate) as two adjacent fields, so ownership is never ambiguous.
- **Instant feedback**: when a session is created, show a "Thinking…" activity right away, until the agent's first activity arrives or 10 s pass (then show "unresponsive").
- **Session card** in the activity feed: state pill, the current plan checklist, collapsible stream of thought/action activities (ephemeral ones replace in place), external links (PR, dashboard), and a **Stop** button.
- **Elicitations** (input requests, product-spec skill, `references/todos-acceptance-requests.md` §4.15) render as an **Input needed** item row (§8.7) with answer controls in its popover. They also appear in Inbox › Attention.
- Agent-authored content uses the same components as human content. Agents get no special styling beyond the badge.

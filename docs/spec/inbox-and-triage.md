# Inbox and triage

Original spec sections: §4.11, §4.12. Section numbers (§) in this file keep the original spec numbering; see the map in `README.md`.

### 4.11 Inbox (needs-my-attention) — P0
- Notification sources: subscriptions (auto on create/assign/mention/comment), explicit subscribe, project-level subscriptions.
- **Attention** tab (default) — items that block on *you*:
  - agent session `awaiting_input` / `error` where you're delegator or assignee
  - @mentions, newly assigned issues, review requested on a linked PR
  - failed checks on PRs linked to your issues
  - triage items in projects you own triage for
  - release you own: freeze/target date within N days with open issues
- **Other** tab: everything else (status changes, comments on subscribed issues, agent `complete`).
- Actions: open (split view with inline issue/session), mark read/unread (`U`), snooze (`H`, returns on time or new activity), delete (`Backspace`), unsubscribe (`⇧S`), reply to an elicitation inline (select option / free text).
- Reminders on issue/page/release (`H` on the entity).
- Delivery beyond app: browser push + email digests — P1. Settings → Notifications is a simple list: every event always lands in the Inbox; an email digest (off / daily / weekly) is global; Slack is a per-event option shown only when Slack is connected. No desktop channel and no channel matrix.

### 4.12 Triage — P1
- Optional per project. Triage is a tab of the project Issues page, placed before Active (Triage · Active · Backlog · All) and showing the untriaged count; the old `/p/{key}/triage` URL redirects to `/p/{key}/issues?tab=triage`. Issues from agents (proposals), integrations, outsiders land in `triage` category.

**Triage intelligence**
- When an internal agent has the Triage skill and AI is ready, the selected issue shows a Suggestions block: label, assignee, project, priority, and a possible duplicate with a similarity score.
- Each row has Accept and Dismiss. Accept all is `A`. Each accept has Undo.
- With AI off, the block shows the shared off state. With no triage agent, it is hidden.

**Approvals and digest**
- Inbox kind `approval`: an internal agent with approve permission wants a write ("Denrei wants to set label UX on MOB-148"). Approve applies it (Undo); Decline drops it.
- A Daily digest item from Denrei summarizes what changed. Settings → Notifications can turn it off.
- When monthly AI spend crosses the budget, the inbox shows the budget notice.
- Accept / decline / mark duplicate / snooze; rules (ordered): match on fields → set status, labels, assignee, priority, app, **delegate to agent**.

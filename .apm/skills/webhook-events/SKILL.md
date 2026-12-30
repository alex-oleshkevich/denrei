---
name: webhook-events
description: Keep outgoing webhooks complete when the product changes. Use whenever a change adds, renames or removes something a person or agent can do to an issue, comment, epic, release or page - a new action, field, status, sub-item, activity kind, job or MCP tool that writes them - and when touching the activity log, `record_activity`, `record_change`, webhook payloads or the event list in settings.
---

# Webhook events

The activity log is the source of outgoing webhooks. Only environments, deployments and pull request checks have no activity row: they call `queue_event` in `src/actions/webhook_deliveries.rs`. A change that does neither reaches no webhook, and nothing fails to tell you. So the question for every new write is: **which activity row does it leave, and what is its event called?**

## Decide first

| The change | What to do |
| --- | --- |
| A new action or field on an issue, comment, attachment, epic, release or page | Write activity, name the event, offer it in settings (steps below) |
| A new way to do an existing action (MCP tool, job, bulk edit) | Call the same function in `src/actions/`, so it writes the same row. Never update the table directly |
| A new kind of item (as pages were) | Ask the user whether webhooks cover it. It needs a subject column on `activity`, which is a schema change to approve |
| Environments, deployments and the checks of a pull request | Call `queue_event` with the item as its fields, before `record_change`. Send only when the state changed |
| Layout only: order, width, favorites, reactions, read state | No activity and no event |
| Sessions, memories, members, projects, uploaded files | Not covered by webhooks today. Do not add them without the user's decision |

## Steps for a new event

1. **Write the row** in the transaction of the change, with `record_activity` for an issue or `record_subject_activity` for an epic, release or page, and pass the returned `Change` to `record_change`. It must stay the last statement: deliveries are queued there, so a rollback also removes them. An activity `Change` left out of that call sends nothing.
2. **Pass the real actor.** A function without an actor gains the parameter. Never use the item's author instead.
3. **Shape the data.** A field change is `<subject>.changed` with `{field, from, to}`. Anything else is its own kind, `<subject>.<past tense verb>`. Long text (a description, a body, notes) stores only the field, never the text, and its event joins `TEXT_EDITS` in `src/actions/activity.rs`: edits by one person within ten minutes become one row and one message. Never store a secret.
4. **Name the event** in `EVENTS` in `src/actions/webhooks.rs`, and offer it in `WEBHOOK_EVENT_GROUPS` in `ui/src/features/settings/webhooks/webhooks-data.ts` with a group and a short label. A `.changed` row becomes `<subject>.<field>_changed`, without `_id`: `status_id` gives `issue.status_changed`.
5. **Fill the payload.** `change` holds names beside ids (`{"id": "...", "name": "Done"}`). An id gets its name from `names_of` in `src/actions/webhook_messages.rs`, so a new kind of item needs a line there. A new field that people see is also in the item that this file sends.
6. **Describe it in the feed.** Add the text in `ui/src/features/issues/activity-text.ts` or the epic and release feeds. An unknown kind shows its raw name to people.

## Event names are a contract

Other people's services match on them, and saved webhooks store them. Never rename or remove an event, or change the meaning of a payload field, without the user's approval. If one must go, the same change migrates the names saved in `webhooks.events`. Adding events and payload fields is safe. A new event reaches webhooks that already exist only if they subscribe to `*`.

## Check

- In tests and on a dev build, writing activity without a name in `EVENTS` panics, and a test in `tests/it/webhooks.rs` fails when the settings page and `EVENTS` differ. Neither sees raw SQL that inserts activity, nor a write that leaves no activity at all, so check step 1 by hand.
- On dev, subscribe a test receiver to the event, make the change in the app and once through MCP, and read the delivery in the webhook's log: right event, actor, `from` and `to`, once for each change.
- An issue or plan that adds an action has a criterion for its event, or says why there is none.

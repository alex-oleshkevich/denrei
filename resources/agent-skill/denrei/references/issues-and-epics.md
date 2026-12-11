# Issues and epics: templates and examples

Fields hold status, priority, labels, assignee, epic, parent, relations and criteria, so no body repeats them. Write each body as a note to the teammate who will do the work. The templates show which ideas come first. They are not wording to copy, so always write in your own words. Leave out anything that has no facts. Pass the criteria in the `criteria` argument of `issue_create`. Ceilings count the body only.

A short body has no headings. Put a bold label on its own line only where it helps a reader scan, as in a bug's **Actual:** and **Expected:**. A long description, over about 150 words with distinct parts, may use headings at level 2.

## Contents

- Titles
- Task
- Bug
- Feature
- Sub-issue
- Epic
- Epic status update
- Splitting work

## Titles

- Task: start with a verb, "Show the saved time after a paste".
- Bug: start with the symptom, "Refund posts in the wrong currency".
- Feature: start with who can do what, "Customers refund an order in one step".

## Task

Start with the bigger picture: what people get from this work and how it fits with the features around it. Then say what to do. Add context only if it changes how the work gets done, such as a decision, a limit or a link to the plan.

Do not list files, functions or places to look. Whoever picks up the task reads the code and finds them. Do not write Scope or In/Out lists. If something must stay as it is, say so in one sentence.

```
<The bigger picture: what people get, and how this connects to the features around it.>

<The task: what to change, in a sentence or two.>

<Context, only if it changes the work: a decision, a limit, a link.>
```

Example:

```
When someone pastes or drops content into a page, the editor saves it, but the footer still shows the time of the last typed edit. People think the paste was lost and paste again, which leaves duplicate blocks and extra entries in version history.

Make the footer show the save time ("Saved 12:04") within a second of a paste or drop, the same way it does for typing.

Keep the 2-second autosave delay for typing. It was set in ABC-88 to cut history noise.
```

```
criteria: [
  "Pending edits save before the paste applies.",
  "If the save fails, the footer shows the error text and the pasted block stays in the editor.",
  "The footer fits at 375 px and 1280 px."
]
```

Write the criteria as the observable result, then the error path (what the user sees when it fails).

## Bug

Open with one plain sentence on what goes wrong and who it hits. Then give **Actual:** and **Expected:**. Add the steps, the environment and the exact error text when you have them. Add context, such as a limit or a related decision, only if it helps the fix.

````
<One sentence: what goes wrong, for whom, and since when if you know.>

**Actual:**
<What happens.>

**Expected:**
<What should happen.>

**Steps to reproduce**
1. <Action>
2. <Action>

**Environment:**
<Version, browser, device or data. Leave it out when it does not matter.>

```
<Exact error text or stack trace. Write [redacted] for a secret or personal data.>
```
````

Example:

````
Android users cannot attach files over 25 MB, so screen recordings fail on almost every bug report they file. iOS accepts the same files.

**Actual:**
The upload reaches 100% and then shows "413 Payload Too Large".

**Expected:**
The upload succeeds up to 100 MB, which is the limit on every platform.

**Steps to reproduce**
1. Open any issue in the Android app.
2. Attach a 30 MB video.

**Environment:**
Android app 2.14.0 on Android 15. iOS app 2.14.0 uploads the same file.

```
413 Payload Too Large
```
````

```
criteria: [
  "An Android upload of 100 MB succeeds.",
  "A test covers an Android upload between 25 MB and 100 MB."
]
```

Write the criteria as the fix, seen from outside, then a check that keeps the bug fixed.

## Feature

A feature is a task with the `feature` label. Say who can do what and why it matters, in one or two sentences, then link the plan page. The plan page holds the design, so do not copy it into the issue.

```
<Who> can <do what>. <Why it matters.>

The design is in [[page:<Plan title>]].
```

Example:

```
Customers can refund an order in one step from the order page. Today support does each refund by hand, and it takes about 6 minutes.

The design is in [[page:Refunds plan]].
```

```
criteria: [
  "A customer refunds a paid order from the order page.",
  "If the amount exceeds the payment, the page shows \"Refund exceeds the payment.\""
]
```

## Sub-issue

Ceiling: 120 words. Say in one or two sentences what this piece does for the parent's outcome. The sub-issue has its own criteria. Create it with `parent: <key>`, `assignee: <the parent's assignee>` and `delegate: "me"`. With a person's API key, pass `assignee: "me"` and no delegate.

```
The one-step refund needs the ledger to book each refund in the order currency. Today it books every refund in USD, and finance corrects EUR refunds by hand.
```

```
criteria: [
  "The ledger books a refund in the order currency.",
  "A refund over the original amount fails with \"Refund exceeds the payment.\""
]
```

## Epic

Ceiling: 250 words. Say who gains what and why now. Then describe what the team has when the epic is done: what a user can do, what stops being manual. Do not list the scope, because the issue list shows it. Then add **Non-goals** and **Success measure**. Set a date only in `target_date`.

```
<Who> can <do what>. <Why now.>

<What we have when the epic is done, in two to four sentences.>

**Non-goals**
- <What stays out, and why in a few words>

**Success measure**
- <A number or a yes/no check, and where to read it>
```

Example:

```
Customers can refund an order in one step. Support handles 300 refund requests a week by hand, and the queue grows each month.

When this is done, support no longer touches refunds. A customer refunds all or part of an order from the order page, the money goes back through the payment provider, and the ledger books it in the order currency, so finance stops correcting EUR refunds.

**Non-goals**
- Chargebacks, which the payment provider handles
- Store credit

**Success measure**
- Manual refund requests drop below 30 a week in the support dashboard.
```

- Attach the plan page with `epic_page_add`.
- Record a decision with `memory_record`, not in the body.
- Name the epic by its outcome in three to six words: "One-step refunds".

## Epic status update

Ceiling: 80 words. Denrei has no tool for epic comments. Give the update in your reply to the user, and leave the epic unchanged.

Start with a health word (On track, At risk or Off track) and the reason. Then say what moved since the last update, what comes next and who owns it, and the risk you see. Write a short paragraph. Use a list only when several separate things moved.

Good:

```
At risk: the currency conversion API is still not live in staging. The refund API and its tests merged (ABC-30, ABC-31), and Dana started the settings screen. Next, Dana builds the settings form against a stub, so the UI work does not wait. If staging access slips another week, we miss the target date.
```

Bad, a form with four labeled lines:

```
Health: At risk.
Changed: Refund API merged.
Next: Settings form. Owner: Dana.
Risk: Staging.
```

## Splitting work

- Split by an outcome a user can see, not by layer: "Refund posts to the ledger" beats "Write the migration".
- Order slices so each ships alone. Link the order with `relation_add {kind: "blocks"}`.

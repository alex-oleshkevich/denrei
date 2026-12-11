# Issues and epics: templates and examples

Fields hold status, priority, labels, assignee, epic, parent, relations and criteria, so no body template carries them. Drop any section that has no facts. Pass the criteria in the `criteria` argument of `issue_create`. Ceilings count the body only.

## Contents

- Titles
- Task
- Bug
- Feature
- Sub-issue
- Epic
- Epic status update

## Titles

- Task: start with a verb, "Show the saved time after a paste".
- Bug: start with the symptom, "Refund posts in the wrong currency".
- Feature: start with who can do what, "Customers refund an order in one step".

## Task

Ceiling and section order are in `SKILL.md`, "Lengths".

```
<Outcome: what is true when this is done, 1 to 3 sentences.>

<Context: why now, one or two sentences or a link to the plan or report.>

## Scope
In: <what changes>
Out: <what must not change>

## Pointers
<Files, symbols or pages to read. Existing code to reuse.>
```

Example:

```
After a paste or drop, the editor footer shows "Saved 12:04" within one second.

## Scope
Out: autosave timing.

## Pointers
The paste handler in the editor module. Reuse the existing save call.
```

Criteria, one observable result each:

```
criteria: [
  "Pending edits save before the paste applies.",
  "If the save fails, the footer shows the error text and the pasted block stays in the editor.",
  "The footer fits at 375 px and 1280 px."
]
```

Template criteria: the observable result, then the error path (what the user sees when X fails).

## Bug

Ceiling and section order are in `SKILL.md`, "Lengths". Context holds facts such as limits, config or related decisions.

````
Briefly explain the observed bug.

**Actual:**
<what happens>

**Expected:**
<what should happen>

## Steps to reproduce
1. <Action>
2. <Action>

## Environment
<Version, browser, data, or "all" when it does not matter.>

## Context
<Background facts: limits, config, related decisions.>

## Error text
```
<Exact message or stack trace. Write [redacted] for a secret or personal data.>
```
````

Template criteria: the fix as an observable result, then a check that the bug stays fixed.

Example:

````
File upload fails on Android when i do that and this.

**Actual:**
An Android upload over 25 MB fails with "413 Payload Too Large".

**Expected:**
The upload succeeds up to 100 MB, as on iOS.

## Steps to reproduce
1. Open the app on Android.
2. Attach a 30 MB video to an issue.

## Environment
Android app 2.14.0 on Android 15. iOS 2.14.0 accepts the same file.

## Context
The upload limit is 100 MB on every platform.

## Error text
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

## Feature

Ceiling and section order are in `SKILL.md`, "Lengths". The plan page holds the design.

```
<Who> can <do what>. <Why, one sentence.>

Plan: [[page:Refunds plan]]
```

Template criteria: an observable result, then the error path.

Example:

```
Customers can refund an order in one step. Support spends 6 minutes on each manual refund.

Plan: [[page:Refunds plan]]
```

```
criteria: [
  "A customer refunds a paid order from the order page.",
  "If the amount exceeds the payment, the page shows \"Refund exceeds the payment.\""
]
```

Do not copy the plan into the issue.

## Sub-issue

Ceiling: at most 120 words. The sub-issue has its own criteria. Create it with `parent: <key>`, `assignee: <the parent's assignee>` and `delegate: "me"`. With a person's API key, pass `assignee: "me"` and no delegate.

```
Refunds post to the ledger in the order currency.
```

```
criteria: [
  "The ledger writer reads the order currency.",
  "The ledger writer rejects a refund over the original amount with \"Refund exceeds the payment.\""
]
```


## Epic

Ceiling: at most 250 words. The description answers who gains what and how anyone will know. Sections in order: Outcome line, Scope, Non-goals, Success measure. Set any date in `target_date`, never in the body. Do not expoe scope, scope is already seen in issue list. Instead, tell what we would get when epic is done.

```
<Who> can <do what>. <Why now, one sentence.>

Tell here the expected state after the epic is imlplemented...

**Non-goals**
- <What is out, and why in a few words>

**Success measure**
- <A number or a yes/no check, and where to read it>
```

Example:

```
Customers can refund an order in one step. Support handles 300 refund requests a week by hand.

In this epic we implement full and partial refunds from the order page and ledger entries in the order currency.

**Non-goals**
- Chargebacks, which the payment provider handles
- Store credit

**Success measure**
- Manual refund requests drop below 30 a week. Read it in the support dashboard.
```

- Attach the plan page with `epic_page_add`.
- Record a decision with `memory_record`, not in the body.
- Name the epic by its outcome in three to six words: "One-step refunds".

## Epic status update

Ceiling: at most 80 words. Denrei has no tool for epic comments. Give the update in your reply to the user, and leave the epic unchanged. Four labeled lines:

```
Health: <On track | At risk | Off track>. <Reason in one sentence.>
Changed: <What moved since the last update, as facts.>
Next: <Action>. Owner: <name>.
Risk: <Risk and what limits it, or "None known.">
```

Example:

```
Health: At risk. The currency conversion API is not live in staging.
Changed: Refund API and tests merged (ABC-30, ABC-31). Settings screen started.
Next: Wire the settings form. Owner: Dana.
Risk: Staging access may slip a week. The UI work continues against a stub.
```


## Splitting work

- Split by outcome a user can see, not by layer: "Refund posts to the ledger" beats "Write the migration".
- Order slices so each ships alone. Link the order with `relation_add {kind: "blocks"}`.

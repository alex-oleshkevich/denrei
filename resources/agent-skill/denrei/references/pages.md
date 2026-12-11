# Pages: types, templates, naming and nesting

Each template shows the page title as a separate field. Never repeat it as a heading. Every page starts with its outcome sentence, never with a heading. A replaced record starts with "Replaced by [[page:<page_id>]]." before its old first sentence. A how-to or runbook whose steps nobody ran starts with "Nobody has run these steps yet."

## Contents

- Choosing a type
- Naming and nesting
- Tutorial
- How-to
- Runbook
- Reference
- Glossary page
- Changelog entry
- Explanation
- Area overview
- Onboarding
- ADR
- RFC or design doc
- Plan
- Product spec
- Postmortem
- Meeting notes
- Research note
- Retrospective

## Choosing a type

Ask two questions. Does the reader act or think? Is the reader learning or working?

| | Learning | Working |
|---|---|---|
| Acting | Tutorial | How-to, runbook |
| Thinking | Explanation | Reference, glossary page, changelog entry |

Area overviews and onboarding pages are hubs of links. Records fit none of these cells: ADR, RFC, plan, product spec, postmortem, meeting notes, research note and retrospective. Each captures a decision, plan, event or finding. Plans and specs stay open until done or shipped. The others freeze when decided or posted.

## Naming and nesting

- **How-to titles** name the goal: "Rotate the API key".
- **Tutorial titles** name the result: "Build your first board".
- **Explanation titles** ask the question: "Why issues belong to projects".
- **Reference titles** name the entity: "Issue".
- **Record titles** carry a number in order: "ADR 12: Upload straight to storage", "RFC 3: One-step refunds".
- **Postmortem and retrospective titles** start with the date: "2026-12-09 thumbnail outage".
- Create a page under a parent with `page_create {parent}`. Move it with `page_move`.

## Tutorial

Ceiling: at most 1,500 words. Second person, present tense. Every step shows its expected output. Offer no alternatives and little explanation. Test every step. Title field: "Build your first board".

```
You build a board with three columns in about 10 minutes.
## Before you start
- A project you can edit.
## 1. Open the board view
Select Board in the project header. You should see an empty board.
## Next
How-to: [[page:Create a saved filter]]. Explanation: [[page:Why issues belong to projects]].
```

## How-to

Ceiling: at most 600 words. Imperative, short sentences. One goal. No history and no alternatives. If you know no exact command or click for a step, leave the step out and ask the owner in an issue. Title field: "Move an issue to another project".

```
Use this when an issue belongs in a different project. You need edit access to both.

1. Open the issue.
2. Select Move.
3. Choose the project.

To check, the issue shows in the new project. If the system refuses the move, you lack edit access to the target.
```

## Runbook

Ceiling: at most 400 words. For a person who may be tired and in a hurry. Give exact commands and the expected result of each. If you know no exact command for a step, leave the step out and ask the owner in an issue. Title field: "Runbook: queue depth above 10,000".

```
Bring the email queue back under 1,000 jobs.
## Trigger
The alert "queue depth high". Impact: emails arrive late. Owner: the platform team.
## Check first
1. `queue stats`. Expect depth above 10,000. If not, close the alert.
## Steps
1. Scale workers: `workers scale 8`. Expect depth to fall within 5 minutes.
## Verify
Depth is under 1,000 and the alert clears.
## Escalate
Page the platform team if depth still grows after 15 minutes.
```

## Reference

Ceiling: as long as the entity needs. Describe. Do not instruct. Use the same order for every entry. A table fits here because readers compare fields. Title field: "Issue".

```
An issue is one unit of work in a project.

| Field | Type | Required | Default | Notes |
|---|---|---|---|---|
| title | text | yes | none | Up to 255 characters |

Errors: `Not found.` when the key does not exist.
Related: [[page:Create an issue]], [[page:Why issues belong to projects]].
```

## Glossary page

Search before you create one. Never make a page for a single term. Title field: "Glossary".

- Keep one page titled "Glossary" in each project home for project terms, and one in the workspace wiki for shared terms.
- Open with one sentence that says whose terms these are.
- List entries A to Z. Each entry is a level-2 heading with the term as the team writes it.
- Define in 1 or 2 sentences, at most 40 words: "A <term> is a <broader thing> that <what sets it apart>."
- Add optional lines only when they hold facts: "Example:", "Not to be confused with:" and "See:" with a page link.
- Write a synonym as one line: "Album link: see Shared link." Write a retired term as "Do not use. Use Moment."
- Add a term when a word has a team meaning in two or more issues or pages. Add it also when a person asks what it means.
- To edit, call `page_get`, insert the entry in A to Z order, then call `page_update` with the version you read.
- Define team vocabulary only on this page, and link to it by page id, because two Glossary pages share the title. A Reference page defines its own entity in its first line.
- To rename a term, change the heading and keep the old name as a "see" line. Remove a term only when no page found by `page_search` uses it.

```
These are the terms of the photo-sharing project.
## Moment
A moment is a group of photos taken within 2 hours at one place.
Example: 40 photos from one dinner form one moment.
Not to be confused with: album (a group the user picks by hand).
```

## Changelog entry

Ceiling: one line per change. Group by Added, Changed, Fixed, Removed and Security. Write what the user saw, not what the code did. Latest release first.

```
Version 1.2.0 adds label filters and fixes refund currency.
## 1.2.0 (2026-12-11)
### Added
- Filter issues by label.
### Fixed
- Refunds in a non-default currency showed in USD in the ledger.
```

## Explanation

Ceiling: at most 2,000 words. Discuss. Do not instruct. State the answer first, then the forces, then the alternatives. Date the page when its reasons depend on a situation that can change. Title field: "Why issues belong to projects".

```
Each issue lives in one project because statuses and numbering are per project.
## Forces
<The constraints that shaped the design.>
## Alternatives
- Workspace-wide numbering: rejected because keys lose their project prefix.

```

## Area overview

Ceiling: at most 300 words. Orient and link. Update the list whenever a page is added or removed. Title field: "Billing".

```
Pages about refunds, invoices and the ledger. For engineers and support.
## Pages
- [[page:Refund a payment]]: steps for support.
- [[page:Ledger]]: fields and entry types.
- [[page:ADR 12: Post refunds in the order currency]]

Owner: Dana. Ask in the billing channel.
```

## Onboarding

Ceiling: at most 300 words. A hub of links, like an area overview. Get a newcomer to a first useful action on day one. Link to other pages. Do not explain. Title field: "Welcome to the billing team".

```
The billing team handles refunds, invoices and the ledger. Start with the first-hour page.
## Your first hour
[[page:Build your first board]]
## Week one
- [[page:Move an issue to another project]]
- [[page:Refund a payment]]
## Who to ask
Dana for the ledger. Sam for access.
```

## ADR

Ceiling: at most 500 words. One decision, in active voice: "We will". The first sentence is the decision. Sections in order: Context, Options considered, Consequences. Title field: "ADR 12: Post refunds in the order currency".

```
We will post each refund to the ledger in the currency of its order.
## Context
<The forces, as facts.>
## Options considered
- Convert to USD at refund time: rejected because finance reports per order.
## Consequences
- Finance reports per order need no conversion.
- Refunds across currencies need a manual path.
```

When a new ADR replaces this one, add "Replaced by [[page:<page_id>]]." before the first sentence of the old page. Keep the decision sentence and change nothing else. Number the new one in sequence.

## RFC or design doc

Ceiling: at most 3,000 words. Name the decider and the decide-by date. Without them the page is a long email. Title field: "RFC 3: One-step refunds".

```
We propose one-step refunds from the order page.
Author: Dana. Reviewers: Sam, Lee. Decider: Sam. Decide by: 2026-12-18.
## Goals and non-goals
Goal: support staff refund an order in one step. Non-goal: chargebacks.
## Design
The order page calls one refund endpoint. The endpoint posts to the ledger in the order currency.
## Alternatives
- Keep the two-step flow: rejected because support spends 6 minutes on each refund.
## Risks
- The provider may reject partial refunds. Check with a test payment first.
## Decision
Accepted on 2026-12-18.
```

Freeze it once decided. Write an amendment as a new page, and add "Replaced by <link>." before the first sentence of the old one.

## Plan

Ceiling: at most 2,000 words. Implements a decided change. Slices ship alone, each with a check. A page may name issue keys. Title field: "Plan: One-step refunds".

```
Refunds take one step from the order page. Spec: [[page:Refunds spec]].
## Current state
<What exists now, with paths.>
## Approach
<The design in short paragraphs.>
## Slices
1. <Slice outcome>. Done when: <observable check>. (ABC-30)
2. <Slice outcome>. Done when: <check>. (ABC-31)
## Risks
- <Risk and the order or check that limits it>
## Open questions
- <Question>. Owner: <name>.
```

Attach the plan to its epic with `epic_page_add`.

## Product spec

Ceiling: at most 2,000 words. Describe the user's situation before the feature. Number the flows and include the error path. Acceptance criteria go on the issues that build the spec, in their `criteria` field, never in the page. Title field: "Refunds".

```
Support can refund an order from its page in one step.

Owner: Dana.
## Problem
Support refunds 300 orders a week by hand. Each takes 6 minutes.
## Behavior
1. Support selects Refund on an order. The system shows the refundable amount.
2. Error: the amount exceeds the payment. The system shows "Refund exceeds the payment."
## Non-goals
- Chargebacks.
## Success measure
Manual refund requests drop below 30 a week.
```

## Postmortem

Ceiling: at most 1,500 words. Blameless: name the gap in the system, never a person. Write "the deploy tool allowed a push with failing tests", not "Sam pushed bad code". Title field: "2026-12-11 refund ledger outage".

```
<What happened and how it ended, in two sentences.>

Severity: 2. Authors: Dana, Lee.
## Impact
<Who was affected, for how long, with numbers.>
## Timeline
- 09:12 Alert fired.
- 09:20 Queue paused.
## Causes
- The ledger writer retried without a limit.
## Action items
- [ ] Cap retries at three. Owner: Lee. Due: 2026-12-18. (ABC-44)
```

## Meeting notes

Ceiling: at most 300 words. Record decisions and actions, not the discussion. Title field: "Refunds sync 2026-12-11".

```
The team chose the order currency for refunds.

Attendees: Dana, Sam, Lee. Purpose: choose the refund currency.
## Decided
- Refunds use the order currency. Owner: Dana.
## Actions
- [ ] Update the ledger writer. Owner: Lee. Due: 2026-12-15.
## Open questions
- Who approves refunds over 10,000?
```

## Research note

Ceiling: at most 2,000 words. Give the answer and your confidence first. Then the question, method, findings and open questions. Say how you know. Title field: "Which payment providers support partial refunds".

```
Providers A and B support partial refunds. Provider C is unverified.
Confidence: medium. We verified two of three providers from their docs.
## Question
Which payment providers support partial refunds?
## Method
<What you read or ran, with dates.>
## Findings
- Provider A supports partial refunds (docs, checked 2026-12-11).
## Open questions
- Provider C limits are not documented.
```

## Retrospective

Ceiling: at most 500 words. Keep, change and actions. Each action has an owner. Title field: "2026-12-11 refunds sprint retrospective".

```
Keep the daily ledger check and add a contract review before design.
## Keep
- Daily ledger check.
## Change
- Review the provider contract before design starts.
## Actions
- [ ] Add the contract check to the plan template. Owner: Sam.
```

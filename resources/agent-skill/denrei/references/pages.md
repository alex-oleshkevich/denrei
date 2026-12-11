# Pages: where they go, how they read, and one template per type

A page is for someone who reads it months later and missed the conversation behind it. This file says where each page goes, how to title it, and what each type looks like.

## Contents

- Where a page goes
- Titles
- How a page reads
- Choosing a type
- Folder page
- Tutorial
- How-to
- Runbook
- Reference
- Glossary
- Changelog
- Explanation
- Onboarding
- ADR
- RFC or design doc
- Plan
- Product spec
- Postmortem
- Meeting notes
- Research note
- Retrospective

## Where a page goes

A page about one project goes in that project's home. A page about the whole team, or about more than one project, goes in the wiki (`home: "wiki"`).

Each home has a small set of root folders. A folder is an ordinary page whose subpages are all of one kind. Denrei lists a page's subpages under its body, so a folder needs no list of links.

| Root page | What goes in it | Home |
|---|---|---|
| Onboarding | Pages that get a newcomer to useful work | Wiki, or a project with its own newcomers |
| Guides | Tutorials and how-tos | Both |
| Concepts | Explanations: why things are the way they are | Both |
| Reference | Reference pages, one per entity | Both |
| Runbooks | One runbook per alert or symptom | Both |
| Specs | Product specs | Project |
| Plans | Plans | Both |
| ADRs | Architecture decision records | Both |
| RFCs | RFCs and design docs | Both |
| Postmortems | Postmortems | Both |
| Meeting notes | Meeting notes | Both |
| Retrospectives | Retrospectives | Both |
| Research | Research notes | Both |
| Teams | One page per team: what it owns and how to reach it | Wiki |
| Branding | Logo, colors, type, voice and tone, product names | Wiki |
| Glossary | A single page, not a folder | Both |
| Changelog | A single page, not a folder | Project |

Rules:

1. Put every typed page under its root folder. Never create one at the root of a home. Only the Glossary and Changelog pages live at the root.
2. Before you create a page, find its folder: `page_search {query: "Runbooks", home: "ABC"}`. The folder is the hit with exactly that title and `parent_id: null`. Then call `page_create {parent: <folder page_id>, title, body}`.
3. If the folder does not exist, create it with the first page of its kind: `page_create {home: "ABC", title: "Runbooks", body: <one or two sentences>}`. Never create an empty folder in advance.
4. Use these folder names exactly, so every home looks the same. If no folder fits, ask the person who gave you the task before you add a new root folder.
5. A folder can hold area pages ("Billing") when one area has more than about seven pages in it. Numbered and dated records (ADRs, RFCs, postmortems, meeting notes, retrospectives) need no area pages, because their numbers and dates already sort them.
6. Nest at most three levels: root folder, area page, page. A page gets its own subpages only when they are parts of it, such as the parts of a long tutorial.
7. A new page goes last under its parent, so records stay in the order they were written. Use `page_move {page, after}` only to fix an order a reader depends on.
8. If you find a page you created at the root, or in the wrong folder, move it with `page_move {page, parent}`. Move someone else's page only if they ask.

## Titles

The folder already says what kind of page it is. Never repeat it in the title: "Rotate the API keys" under Guides, not "How-to: Rotate the API keys". Write titles in sentence case and keep them under about 70 characters. Do not title a page "Overview" or "Introduction".

- A how-to names the goal, verb first: "Rotate the API keys".
- A tutorial names what the reader builds: "Build your first board".
- A runbook names the alert or symptom the reader sees: "Queue depth above 10,000".
- An explanation names the question or the idea: "Why issues belong to projects".
- A reference page names the entity: "Issue".
- A spec names the feature: "Refunds". A plan names the outcome: "One-step refunds".
- A research note asks its question: "Which payment providers support partial refunds".
- An ADR or RFC starts with its number, a period and the decision: "12. Post refunds in the order currency", "3. One-step refunds". In prose, write "ADR 12" or "RFC 3".
- A postmortem, meeting notes page or retrospective starts with its date in ISO form: "2026-12-11 Refund ledger outage", "2026-12-11 Refunds sync", "2026-12-11 Refunds sprint".

ADRs and RFCs are numbered in order inside their folder, starting at 1. Never reuse a number. To find the next one, call `page_get {page: <ADRs folder page_id>}`, read the titles of its subpages, and add one to the highest number.

Titles must be unique to link by title. `[[page:Title]]` fails when two pages anywhere your API key reaches share the title, and folder names repeat in every home. Link a folder, a Glossary or a Changelog by page id: `[[page:<page_id>]]`. If `page_search` finds another page with the title you want to link, use the page id too.

## How a page reads

Write as a colleague would explain the topic to someone who missed the meeting, in whole sentences and with the point first. The templates below show the shape of each type. Write the content in your own words, for the case in front of you.

Start with one to three sentences that give the outcome, the answer or the decision. Never start with a heading. A reader who stops after the lead should know what the page says.

The title field is the page's only level-1 heading, so never repeat it in the body. Sections are level 2 and subsections level 3. Never skip a level and never go deeper than level 3; content that needs a level 4 is a separate page. A short page, or a section of one paragraph, needs no heading at all. Add one only where a reader would want to jump. Never follow a heading with a sentence that says it again in other words, and never leave a heading empty.

Use a numbered list for steps in order, and bullets for a real set of separate items. Write reasons, trade-offs and causes as sentences. Never start list items with a bold label and a colon.

Write facts as sentences: "Dana owns the ledger" and "Sam decides by 2026-12-18", not "Owner: Dana." or "Decider: Sam. Decide by: ...". Put severity, dates and people in the lead or in the section where they matter. Use a table only when the reader compares three or more items on the same attributes, such as the fields of an entity. Denrei records the author and the edit history, so no page lists its authors, status or last-checked date.

ADRs, RFCs, postmortems, meeting notes, research notes and retrospectives are records. They freeze once decided or posted, and change only when a new page replaces them. Then add "Replaced by [[page:<page_id>]]." before the first sentence of the old page and change nothing else.

If nobody ran the steps of a how-to or runbook, its first sentence is "Nobody has run these steps yet." If you know no exact command or click for a step, leave the step out and ask the owner in an issue.

## Choosing a type

Ask two questions. Does the reader act or think? Is the reader learning or working?

| | Learning | Working |
|---|---|---|
| Acting | Tutorial | How-to, runbook |
| Thinking | Explanation | Reference, glossary, changelog |

Records fit none of these cells: ADR, RFC, plan, product spec, postmortem, meeting notes, research note and retrospective. Each captures a decision, a plan, an event or a finding. Plans and specs stay open until the work is done or shipped. The others freeze when decided or posted.

## Folder page

At most 300 words. One or two sentences on what the folder holds and who reads it. If one page is the place to start, link it. Do not list the subpages: Denrei shows them under the body. An area page inside a folder reads the same way.

Under Runbooks, titled "Runbooks":

```
What to do when an alert fires in production. Each page handles one alert, for whoever is on call that week. If you are new to the rotation, start with [[page:Queue depth above 10,000]], the alert that fires most often.
```

## Tutorial

At most 1,500 words. Second person, present tense. One path, no alternatives, little explanation. Every step tells the reader what they should see. Run every step before you publish. Goes under Guides.

Titled "Build your first board":

```
You build a board with three columns for your team's work. It takes about 10 minutes, and you need a project you can edit.

## Open the board view

Select Board in the project header. You see an empty board with one column, Backlog.

## Add the columns

1. Select Add column and type "In review".
2. Add a column named "Shipped".

The board now has three columns, and new issues land in Backlog.

## Where to go next

To show only some issues on the board, read [[page:Create a saved filter]]. To learn why each issue belongs to one project, read [[page:Why issues belong to projects]].
```

## How-to

At most 600 words. Imperative, short sentences, one goal. No history and no alternatives. Goes under Guides.

Titled "Move an issue to another project":

```
Move an issue when the work belongs to a different team. You need edit access to both projects.

1. Open the issue.
2. Select Move.
3. Choose the project.

The issue now shows in the new project with a new key. If Denrei refuses the move, you lack edit access to the target project.
```

## Runbook

At most 400 words, for a person who may be tired and in a hurry. The first sentence names the alert that triggers it and what the steps fix. Then sections in this order: Check first, Steps, Verify, Escalate. Give the exact command and the expected result of each step. Goes under Runbooks.

Titled "Queue depth above 10,000":

```
The "queue depth high" alert fires when the email queue holds more than 10,000 jobs, and customers get their emails late. These steps bring the queue back under 1,000 jobs.

## Check first

Run `queue stats`. If the depth is under 10,000, the alert is stale: close it and stop.

## Steps

1. Scale the workers with `workers scale 8`. The depth starts to fall within 5 minutes.
2. Watch `queue stats` until the depth is under 1,000.

## Verify

The depth stays under 1,000 for 10 minutes and the alert clears.

## Escalate

If the depth still grows after 15 minutes, page the platform team. They own the queue.
```

## Reference

As long as the entity needs. Describe, never instruct. Use the same order for every entry. A table fits here because readers compare fields. Goes under Reference.

Titled "Issue":

```
An issue is one unit of work in a project. Its key, such as ABC-12, joins the project key and a number.

| Field | Type | Required | Default | Notes |
|---|---|---|---|---|
| title | text | yes | none | Up to 255 characters |

Asking for a key that does not exist returns `Not found.`

To create one, read [[page:Create an issue]]. For why issues live in one project, read [[page:Why issues belong to projects]].
```

## Glossary

Keep one page titled "Glossary" at the root of each project home for that project's terms, and one in the wiki for shared terms. Never make a page for a single term. Search first: `page_search {query: "Glossary", home}`.

- Open with one sentence that says whose terms these are.
- Each entry is a level-2 heading with the term as the team writes it, in A to Z order.
- Define the term in one or two sentences, at most 40 words: "A <term> is a <broader thing> that <what sets it apart>."
- Add a sentence with an example, a term it is often confused with, or a link, only when it holds a fact.
- Write a synonym as one line: "Album link: see Shared link." Write a retired term as "Do not use. Use Moment."
- Add a term when a word has a team meaning in two or more issues or pages, or when a person asks what it means.
- To edit, call `page_get`, insert the entry in A to Z order, then call `page_update` with the version you read.
- Define team vocabulary only here. A reference page defines its own entity in its first sentence.
- To rename a term, change the heading and keep the old name as a "see" line. Remove a term only when `page_search` finds no page that uses it.

```
These are the terms of the photo-sharing project.

## Moment

A moment is a group of photos taken within 2 hours at one place. For example, 40 photos from one dinner form one moment. Do not confuse it with an album, which the user puts together by hand.
```

## Changelog

One page titled "Changelog" at the root of the project home, newest release first. One line per change, grouped by Added, Changed, Fixed, Removed and Security. Write what the user saw, not what the code did.

```
What changed in each release, newest first.

## 1.2.0 (2026-12-11)

### Added

- Filter issues by label.

### Fixed

- Refunds in a non-default currency showed in USD in the ledger.
```

## Explanation

At most 2,000 words. Discuss, never instruct. Give the answer first, then the reasons, then the options that lost and why. Write in paragraphs. Date the page in its first paragraph when the reasons depend on a situation that can change. Goes under Concepts.

Titled "Why issues belong to projects":

```
Each issue lives in exactly one project, because statuses, labels and numbering all belong to the project.

## What it buys

A project can rename its statuses without touching any other team's board. Keys stay short and readable, such as ABC-12, because the number restarts in each project.

## What we gave up

Work that spans two teams needs two issues and a relation. We tried workspace-wide numbering first, but keys lost their project prefix and people could no longer tell at a glance which team an issue belonged to.
```

## Onboarding

At most 300 words per page. Get a newcomer to one useful action on the first day, then point them to the pages for their first week. Link to other pages instead of explaining. Goes under Onboarding, titled for the stage: "Your first day", "Your first week".

Titled "Your first week":

```
The billing team handles refunds, invoices and the ledger. By the end of this week you can refund an order on your own.

Start with [[page:Build your first board]] on your first day. After that, read [[page:Move an issue to another project]] and [[page:Refund a payment]], in that order.

Dana knows the ledger best. Ask Sam for access to anything you cannot open.
```

## ADR

At most 500 words. One decision, in active voice: "We will". The first sentence is the decision. Then sections in this order: Context, Options considered, Consequences. Goes under ADRs.

Titled "12. Post refunds in the order currency":

```
We will post each refund to the ledger in the currency of its order.

## Context

Finance reports revenue per order, in the order's currency. Today the ledger converts refunds to USD at the day's rate, so a refunded order rarely nets to zero.

## Options considered

Converting to USD at refund time keeps one currency in the ledger, but finance would have to convert every refund back by hand. We rejected it for that reason.

## Consequences

Finance reports per order need no conversion. A refund paid in a different currency from its order now needs a manual path.
```

When a new ADR replaces this one, add "Replaced by [[page:<page_id>]]." before the first sentence of this page and change nothing else.

## RFC or design doc

At most 3,000 words. Name who decides and by when, in a sentence near the top. Without them the page is a long email. Sections in this order: Goals and non-goals, Design, Alternatives, Risks, Decision. Goes under RFCs.

Titled "3. One-step refunds":

```
We propose that support staff refund an order from its page in one step. Sam decides by 2026-12-18, after Lee and Dana review it.

## Goals and non-goals

Support should refund a full or partial order without leaving the order page. Chargebacks stay out of scope; they follow the bank's process.

## Design

The order page calls one refund endpoint, which posts the refund to the ledger in the order's currency.

## Alternatives

Keeping the two-step flow costs nothing to build, but support spends 6 minutes on each refund.

## Risks

The payment provider may reject partial refunds. A test payment before we start will tell us.

## Decision

Accepted on 2026-12-18.
```

Freeze the page once decided. Write an amendment as a new RFC, and add "Replaced by [[page:<page_id>]]." before the first sentence of the old one.

## Plan

At most 2,000 words. A plan says how a decided change gets done, so that someone who missed every conversation can do their part from the page alone. Write one only when the change has more than one reasonable path or more than one person working on it. A one-step change needs an issue, not a plan. Goes under Plans. Attach it to its epic with `epic_page_add`.

Sections in this order. Leave out a section that has nothing to say, except Security and privacy.

1. **Lead paragraph.** The end state a person can observe, in one to three sentences, and a link to the spec.
2. **Approach.** The shape of the solution in a paragraph or two. Name the past work that is closest to this one and what to copy from it. Name two or three comparable pieces of finished work and what they really took, then say what you expect this one to take.
3. **Scope.** What changes: the systems, documents, teams and customers the plan touches. Name each page, training or promise that describes the old way and must change. Then the tempting extras the plan leaves alone, and why.
4. **Traps.** A numbered list of what a person doing the work is likely to get wrong, and what to do instead.
5. **Assumptions.** Each fact the plan depends on but has not proven, how it gets checked, and what happens if it is false. Usually that is "stop and tell the owner".
6. **What we reuse.** The existing tools, processes, documents or vendors that already cover part of the need. Then one sentence on what is new and why nothing existing covers it.
7. **Security and privacy.** What comes in from outside and how it is checked, who gets access to what, and what new exposure the plan adds. If there is none, say what you checked to know that.
8. **Cost.** What the plan costs to run in time, money and load on people or systems, with the number behind each claim.
9. **Checks.** How the team knows it worked. For each check, say who runs it and whether it blocks Done or is only recorded. At least one check is run by someone who did not do the work.
10. **Slices.** A numbered list. Each slice ships on its own and has an outcome, an owner and its issue key. Its acceptance criteria go on that issue, never on the page. Add one sentence on what the slices must agree on, such as a date or a shared name.
11. **Manual checks.** Steps a person runs by hand: what they do, what they expect, and what counts as a failure.
12. **Not in this plan.** Things a reader could expect here that wait for later, each with where it lands: an issue key or a later plan.
13. **Decisions.** One line each: what was chosen, when, and why. Record a decision that later work must respect with `memory_record` as well.
14. **Changes since approval.** Add this section the first time the work departs from the plan. One line per change: what changed, why, and who agreed.

An open question blocks approval. File it as an issue assigned to the person who can answer (see Blocked in the skill), and move the answer to Decisions. Before you ask for approval, imagine the plan shipped and failed, and list why. Each reason becomes a trap, an assumption with a check, or an accepted risk under Decisions. Then cut what the goal does not need: a second way to do what the team already does, work for a later step planned now, and "later, if we want" items inside the plan.

Titled "One-step refunds":

```
Support staff refund an order from its page in one step, and the refund reaches the ledger in the order's currency. The behavior is in [[page:Refunds]].

## Approach

The order page gets a Refund button that calls the existing refund endpoint once. This copies the invoice-void flow from last spring, which also replaced a two-step form with one button. That work and the credit-note change each took about three weeks with one round of fixes after release, so we expect three to four weeks.

## Scope

The order page, the refund endpoint and the support handbook page on refunds change. The handbook still describes the two-step form, so it gets rewritten in slice 3. Chargebacks stay with the bank's process. Bulk refunds are tempting to add now, but nobody has asked for them.

## Traps

1. The provider rounds partial refunds in some currencies. Send amounts in minor units, never as decimals.
2. Support may refund twice if the button does not disable after the first click.

## Assumptions

1. The provider accepts partial refunds in all six of our currencies. Slice 1 checks this with a test payment in each. If one fails, we stop and ask Dana.

## What we reuse

The refund endpoint and the ledger writer already exist. The only new piece is the button and its confirmation, because no current screen refunds from the order page.

## Security and privacy

Only support staff with the refund role see the button. The refund amount comes from the browser, so the endpoint checks it against the payment before it posts anything.

## Cost

No new infrastructure. Support saves about 6 minutes per refund, or 30 hours a week at 300 refunds.

## Checks

Lee runs a refund in each currency on staging before release; this blocks Done. Dana, who did not build it, refunds one real order in the first week and confirms the ledger entry.

## Slices

1. The refund endpoint accepts partial amounts in all six currencies. Lee, ABC-30.
2. The order page has a Refund button with a confirmation step. Sam, ABC-31.
3. The support handbook describes the new flow. Dana, ABC-32.

All three slices use the name "Refund" for the button and the handbook section.

## Not in this plan

Bulk refunds wait for a request from support (ABC-40).

## Decisions

1. 2026-12-11: refunds post in the order's currency, as ADR 12 decided.
```

## Product spec

At most 2,000 words. Describe the user's situation before the feature. Number the flows and include the error path. Acceptance criteria go on the issues that build the spec, in their `criteria` field, never in the page. Goes under Specs.

Titled "Refunds":

```
Support can refund an order from its page in one step.

## Problem

Support refunds about 300 orders a week by hand, and each one takes 6 minutes across two screens.

## Behavior

1. Support selects Refund on an order. The page shows the amount that can still be refunded.
2. Support enters an amount and confirms. The order shows the refund, and the ledger records it in the order's currency.
3. If the amount is more than the payment, the page shows "Refund exceeds the payment." and posts nothing.

## Non-goals

Chargebacks. They follow the bank's process.

## Success measure

Manual refund requests drop below 30 a week within a month of release.
```

## Postmortem

At most 1,500 words. Blameless: name the gap in the system, never a person. Write "the deploy tool allowed a push with failing tests", not "Sam pushed bad code". The lead paragraph says what happened, how long it lasted, how severe it was and how it ended. Then sections in this order: Impact, Timeline, Causes, Action items. File each action item as an issue and name its key. The issue holds the owner and the due date. Goes under Postmortems.

Titled "2026-12-11 Refund ledger outage":

```
For 40 minutes on 2026-12-11, refunds did not reach the ledger, and finance saw wrong daily totals. We rated it severity 2. It ended when we paused the refund queue and replayed the failed jobs.

## Impact

212 refunds were late by up to 40 minutes. No refund was lost, and no customer was charged twice.

## Timeline

- 09:12 The ledger error alert fired.
- 09:20 We paused the refund queue.
- 09:52 We replayed the failed jobs and the totals matched.

## Causes

The ledger writer retried failed writes without a limit. When the database slowed down, the retries filled the connection pool, and new refunds could not get a connection.

## Action items

- Cap ledger retries at three (ABC-44).
- Alert on connection pool use above 80% (ABC-45).
```

## Meeting notes

At most 300 words. Record what was decided and who does what, not the discussion. The lead says who met, why, and the main outcome. Then sections: Decided, Actions, Open questions. Goes under Meeting notes.

Titled "2026-12-11 Refunds sync":

```
Dana, Sam and Lee met to choose the currency for refunds, and chose the order's currency.

## Decided

- Refunds post in the order's currency. Dana writes it up as an ADR.

## Actions

- Lee updates the ledger writer by 2026-12-15 (ABC-46).

## Open questions

- Who approves refunds over 10,000?
```

## Research note

At most 2,000 words. Give the answer first, then how sure you are and why. Then sections: Method, Findings, Open questions. Say how you know each finding, with its source and the date you checked it. Goes under Research.

Titled "Which payment providers support partial refunds":

```
Providers A and B support partial refunds. We have not verified provider C. We are fairly sure about A and B, because both document it and we tested A with a real payment.

## Method

We read each provider's refund documentation on 2026-12-11 and made one test refund with provider A.

## Findings

- Provider A supports partial refunds. Its docs say so, and our test refund of 5 of 20 EUR went through.
- Provider B supports partial refunds, per its API reference.

## Open questions

- Provider C does not document partial refunds. Sam asked their support on 2026-12-11.
```

## Retrospective

At most 500 words. What to keep, what to change, and the actions that follow. Each action is an issue with an owner. Goes under Retrospectives.

Titled "2026-12-11 Refunds sprint":

```
Keep the daily ledger check, and review provider contracts before design starts.

## Keep

- The daily ledger check caught both currency bugs before release.

## Change

- We learned about the provider's partial-refund limits after the design was done. Review the contract first.

## Actions

- Add a contract review to the plan template (ABC-50).
```

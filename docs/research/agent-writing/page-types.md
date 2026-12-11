# Page types for a team wiki

Researched 2026-12-11 for the Denrei agent skill on writing wiki pages. Text marked **Opinion** is a
judgment, not a sourced fact. Lengths without a source are Opinion.

Gap: Linear, Jira, Notion, GitHub and Shortcut were not researched. Section 9 lists the next step.

## 1. TL;DR

- Classify each page first: tutorial, how-to, reference, explanation, or "not documentation" (ADRs,
  RFCs, plans, PRDs, postmortems, meeting notes, research notes). One quadrant per page
  ([Diataxis](https://diataxis.fr/)).
- A how-to answers one goal. Title it with the goal ("Rotate the API key"), not the tool.
- A tutorial is a guided lesson with a result at every step. Link out for explanation.
- A reference page describes and does not instruct. Link to how-tos and explanations.
- An ADR records one decision in one or two pages, in active voice ("We will ..."). Mark it
  superseded; never delete it ([Nygard, 2011](https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions)).
- Every record page (ADR, RFC, postmortem, meeting note) has status, date and owner at the top.
- Write postmortems blameless: name the system gap, never the person ([Google SRE](https://sre.google/sre-book/postmortem-culture/)).
- Do not write an FAQ page. Put each answer under a heading in the page that owns it ([GDS](https://gds.blog.gov.uk/2013/07/25/faqs-why-we-dont-have-them/)).
- Nest by the reader's question, keep the tree three levels deep, one topic per page, one
  Overview page per area.

## 2. Findings by type

Each type lists purpose, quadrant, reader, required sections, length, tone, lifespan and a template.

### 2.1 Diataxis overview

- **Purpose.** Four documentation types split by two questions: action or cognition, and learning
  or working ([Diataxis](https://diataxis.fr/)).
- **Quadrants.** Tutorial (learning, doing). How-to (working, doing). Reference (working, knowing).
  Explanation (learning, knowing).
- **Rules.** Do not mix types. A reader need not meet them in order ([Diataxis](https://diataxis.fr/)).
- **Lifespan.** Living. This is the index page for the other types.

### 2.2 Tutorial

- **Purpose.** Teach a newcomer by doing something meaningful, with a visible result at each step
  ([Diataxis tutorial](https://diataxis.fr/tutorials/)).
- **Reader.** A newcomer, reading top to bottom.
- **Sections.** What you will build (one sentence, top). Prerequisites. Numbered steps, each with
  one action and its exact expected output. What you learned, with links to next pages.
- **Rules.** Minimise explanation: "explanation distracts ... and blocks their learning"
  ([Diataxis tutorial](https://diataxis.fr/tutorials/)). Avoid choices. Test every step.
- **Length.** 500 to 1,500 words; 5 to 12 steps (Opinion).
- **Tone.** Second person, present tense.
- **Lifespan.** Living and tested. A product change can cascade through every step.

```
# Learn to do X with Y
You build <result> in about <N> minutes.
## 1. <First action>
<Do this.> You should see: <exact output>
## What you learned
Next: [how-to](...), [explanation](...).
```

### 2.3 How-to guide

- **Purpose.** Help a competent reader reach one goal. A how-to is "a practical goal" and a contract:
  if you face this, these steps work ([Diataxis how-to](https://diataxis.fr/how-to-guides/)).
- **Reader.** Someone with a concrete task who already knows the product.
- **Sections.** Goal title. One sentence: when to use it. Numbered steps, one action each. How to
  verify. Optional: two or three common failures, only if known.
- **Rules.** No history, no "why", no alternatives. Define the goal by the user's need, not by
  tool operations ([Diataxis how-to](https://diataxis.fr/how-to-guides/)).
- **Length.** 150 to 600 words. Longer than one screen usually means two guides (Opinion).
- **Tone.** Imperative, short sentences.
- **Lifespan.** Living. Review when the UI or command changes.

```
# Move an issue to another project
Use this when an issue belongs in a different project. You need edit access to both.
1. Open the issue. 2. Select **Move**. 3. Choose the project.
To check, the issue shows in the new project.
```

### 2.4 Reference

- **Purpose.** Describe the product's machinery so a reader can look up a fact. "There should be no
  doubt or ambiguity in reference" ([Diataxis reference](https://diataxis.fr/reference/)).
- **Reader.** A working user or integrator who needs an exact name, type, default or rule.
- **Sections.** Same order for every entry: description, fields (name, type, required, default,
  allowed values), errors, related links.
- **Rules.** Describe only. Generated reference stays accurate to code but is not enough on its own
  ([Diataxis reference](https://diataxis.fr/reference/)).
- **Length.** As long as the entity; one entity per page (Opinion).
- **Tone.** Flat, neutral, complete. Tables for enumerations.
- **Lifespan.** Living. A wrong reference page is worse than none.

```
# <Entity>
<One sentence.>
| Field | Type | Required | Default | Notes |
|---|---|---|---|---|
Errors: <code> when <condition>. Related: <links>.
```

### 2.5 Explanation (concept)

- **Purpose.** Build understanding of why the system works as it does and what the alternatives
  were ([Diataxis explanation](https://diataxis.fr/explanation/)).
- **Reader.** Someone who will change or decide something and reads at leisure.
- **Sections.** A title that asks the question. The answer in two or three sentences. The forces and
  constraints. Alternatives and why they lost (if known). Links to how-tos and reference.
- **Rules.** Discuss, do not instruct.
- **Length.** 600 to 2,000 words (Opinion).
- **Tone.** Plain and discursive; state claims and support them.
- **Lifespan.** Living, but mark a date on pages whose reasons depend on a changing situation.

```
# Why issues belong to projects
<Answer in two or three sentences.>
## <Constraint>
## Alternatives
- <Option>: rejected because <reason>.
```

### 2.6 ADR (architecture decision record)

- **Purpose.** Record one architecturally significant decision and its reasons, so a later reader
  can tell whether the context still holds ([Nygard, 2011](https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions)).
- **Quadrant.** Not documentation.
- **Reader.** A developer who inherits the system, or someone who may reverse the decision.
- **Sections (Nygard).** Title as a short numbered noun phrase, never reused. Status (proposed,
  accepted, deprecated, superseded). Context: forces, value-neutral. Decision: "We will ...". All
  consequences, positive and negative. Nygard: one or two pages, "as if it is a conversation with a
  future developer."
- **Variants.** MADR, renamed "Markdown Any Decision Records" in 3.0.0, adds options considered and
  ships a minimal template ([MADR](https://adr.github.io/madr/)). Y-statements put the decision in
  one sentence: "In the context of ..., facing ..., we decided for ... and neglected ..., to achieve
  ..., accepting ..." ([Zimmermann](https://medium.com/olzzio/y-statements-10eb07b5a177)). ThoughtWorks
  lists lightweight ADRs as Adopt and advises keeping them in source control; the Radar edition I
  could read does not carry the blip, so check the current edition
  ([ThoughtWorks](https://www.thoughtworks.com/radar/techniques/lightweight-architecture-decision-records)).
- **Length.** 150 to 500 words (Opinion); Nygard's ceiling is two pages.
- **Lifespan.** Frozen. Edit only the status line. "If a decision is reversed, we will keep the old
  one around, but mark it as superseded."

```
# ADR <N>: <Short noun phrase>
Status: Accepted | Superseded by ADR <M>. Owner: <name>. Date: <YYYY-MM-DD>.
## Context
<Forces as facts.>
## Decision
We will <decision>.
## Consequences
- <Positive, negative and neutral effects.>
```

### 2.7 RFC and design doc

- **Purpose.** Propose a substantial change and gather review before building it. Google design docs
  are "informal documents" for defining designs ([Ubl](https://www.industrialempathy.com/posts/design-docs-at-google/)).
  Oxide's RFDs cover "an architectural or design decision", process changes and customer-facing API
  changes ([Oxide RFD 1](https://rfd.shared.oxide.computer/rfd/0001)). Rust RFCs cover "substantial"
  changes ([Rust RFCs](https://rust-lang.github.io/rfcs/)).
- **Reader.** Reviewers who approve or reject; later readers who want the reasoning.
- **Sections.** Header (author, reviewers, date, status, decide-by date). Summary (one paragraph).
  Goals and non-goals. Current state (short). Design. Alternatives, each with why it lost. Risks,
  including cost, security, performance and operations. Rollout and open questions, each with an
  owner. Decision and date at the end. Oxide asks for "viable options" and their trade-offs.
- **Rules.** Set a deadline and a decider; otherwise an RFC "is just a long email" (practitioner
  note: [Critical Path](https://buttondown.com/critical-path/archive/an-rfc-without-a-deadline-and-a-decider-is-just-a/)).
  Rust gives a ten-day final comment period and a named shepherd ([Rust RFCs](https://rust-lang.github.io/rfcs/)).
- **Length.** 3 to 10 pages (Opinion). Neward's notes put a large project at about 10 to 20 pages,
  per a search summary, not a full read ([Neward](https://research.tedneward.com/architecture/design-docs)).
- **Tone.** Persuasive but fair. Lay out options evenly, then give the recommendation and why.
- **Lifespan.** Frozen once decided. Later changes need a new doc or a dated amendment.

```
# <Proposal>
Author: <name>. Reviewers: <names>. Status: Draft | In review | Accepted | Rejected. Decide by: <date>.
## Summary
<One paragraph.>
## Goals and non-goals
## Design
## Alternatives
## Risks and open questions
## Decision
```

### 2.8 Implementation plan

- **Purpose.** Sequence the work that delivers a decided change: slices, order, acceptance criteria,
  checks.
- **Quadrant.** Not documentation.
- **Reader.** The builders and the reviewer who checks against the criteria.
- **Sections.** Goal and the spec or ADR it implements. Current state, with paths. Slices, each with
  a "done when" criterion. Risks and the order that avoids them.
- **Length.** 1 to 4 pages (Opinion). Split large plans into one child page per slice.
- **Tone.** Terse. Name files and symbols.
- **Lifespan.** Living while the work runs. Freeze with a Done line and date.

```
# Plan: <Goal>
Implements: <link>. Status: Planned | In progress | Done (<date>).
1. <Slice>. Done when: <observable criterion>.
```

### 2.9 PRD and product spec

- **Purpose.** Say what a feature does for which user, and how success is measured. Shape Up's
  "pitch" does the same job: problem, appetite (how much time it is worth, not how long it takes),
  solution, rabbit holes, limits ([Shape Up](https://basecamp.com/shapeup)).
- **Quadrant.** Not documentation while planned; reference once shipped.
- **Reader.** Designers, engineers, and the person who decides to build it.
- **Sections.** Problem (who, how often, cost now). Goals and non-goals. Behavior as numbered flows,
  including the error path. Acceptance criteria, each checkable. Success measure. Open questions.
- **Length.** 1 to 4 pages (Opinion).
- **Tone.** Direct. Describe the user's situation before the feature.
- **Lifespan.** Living until it ships, then frozen and linked to the reference page.

```
# <Feature>
Owner: <name>. Status: Draft | Approved | Shipped (<date>).
## Problem
## Behavior
1. <User does X>. The system shows Y.
2. Error: <condition>. The system shows <message>.
## Acceptance criteria
- [ ] <checkable statement>
```

### 2.10 Glossary

- **Purpose.** Fix each domain term's meaning so pages, issues and agents use one word for one
  thing.
- **Standard.** ISO 704:2022 sets the principles for forming terms and writing definitions
  ([ISO 704](https://www.iso.org/standard/79077.html)). I did not read the full text. The rules below
  are common terminology practice (Opinion).
- **Rules.** Define by the broader term plus what sets this concept apart. One or two sentences.
  Give the preferred term; list rejected synonyms as "not to be confused with". Never define a term
  with itself. Put examples in a note, not in the definition.
- **Reader.** Anyone meeting the term, including agents.
- **Lifespan.** Living. A changed term breaks pages that use it; date the change.
- **Denrei rule.** A new domain term goes to `GLOSSARY.md` first (repo `AGENTS.md`). The wiki
  glossary links to it or mirrors it. Two copies drift.

```
## <Preferred term>
<Broader term, and what sets this concept apart.>
Not to be confused with: <term>.
```

### 2.11 Runbook and playbook

- **Purpose.** Tell an on-call engineer how to respond to one alert or condition. PagerDuty: a
  runbook outlines individual tasks; a playbook covers the big picture and can use several runbooks
  ([PagerDuty](https://www.pagerduty.com/de/resources/automation/learn/what-is-a-runbook/)). Sources
  disagree on these terms; state the split on the page.
- **Quadrant.** How-to, under pressure.
- **Reader.** An engineer who may be awake, new to the system, and in a hurry.
- **Sections.** Trigger (alert name or symptom). Impact. Check first (one or two checks that confirm
  the trigger). Numbered steps with exact commands. Escalation (who, when). Verify. Owner and last-run
  date.
- **Rules.** Field-test it and update after each run (PagerDuty source).
- **Length.** One or two screens (Opinion).
- **Lifespan.** Living and tested. A runbook not run this quarter needs a check (Opinion).

```
# Runbook: <alert>
Trigger: <alert text>. Owner: <team>. Last run: <date>.
## Check first
1. <command>. Expect <value>. If not, escalate.
## Steps
1. <action>. Expect <result>.
## Escalate
Page <team> if <condition> after <N> minutes.
```

### 2.12 Postmortem (incident review)

- **Purpose.** Record an incident, its impact, causes and the follow-up actions that stop a repeat
  ([Google SRE, ch. 15](https://sre.google/sre-book/postmortem-culture/)).
- **Quadrant.** Not documentation.
- **Reader.** Responders, the owning team, and an engineer who meets the failure later.
- **Blameless.** The postmortem must focus "on identifying the contributing causes of the incident
  without indicting any individual or team" ([Google SRE, ch. 15](https://sre.google/sre-book/postmortem-culture/)).
  Write "the deploy tool allowed a push with failing tests", not "X pushed bad code".
- **Sections (Opinion, common set).** Header (ID, date, severity, status, authors). Summary. Impact.
  Detection. Timeline, one timestamped event per line. Root causes, plural. Trigger and resolution.
  Action items (owner, ticket, priority). Lessons: went well, went poorly, got lucky. Google uses an
  in-house template.
- **Process.** Define triggers before an incident. Review the draft with senior engineers. "An
  unreviewed postmortem might as well never have existed" ([Google SRE, ch. 15](https://sre.google/sre-book/postmortem-culture/)).
- **Length.** 1 to 3 pages (Opinion).
- **Lifespan.** Frozen when published. Action-item status lives in the tracker, linked.

```
# Postmortem: <name>
ID: PM-<N>. Date: <date>. Severity: <level>. Status: Draft | Published.
## Summary
## Impact
## Timeline
- HH:MM <event>
## Root causes
- <system gap>
## Action items
| Action | Owner | Ticket | Priority |
```

### 2.13 Meeting notes and decision log

- **Purpose.** Meeting notes record decisions, owners and actions, not the discussion. A decision
  log is a short, dated, append-only list of decisions, so a reader finds one without reading old
  notes.
- **Quadrant.** Not documentation.
- **Sections.** Meeting: date, attendees, purpose (one line), decided, actions (owner, due), open
  questions. Log entry: date, decision (one sentence), owner, reason (one sentence), link to ADR or
  RFC.
- **Length.** 100 to 300 words (Opinion). A log entry is one line plus links.
- **Lifespan.** Frozen. The log is append-only.

```
# <Meeting type> <YYYY-MM-DD>
Attendees: <names>. Purpose: <one line>.
## Decided
- <Decision>. Owner: <name>.
## Actions
- [ ] <Action>. Owner: <name>. Due: <date>.
```

### 2.14 Onboarding page

- **Purpose.** Get a newcomer to a first useful action on day one.
- **Quadrant.** One tutorial for the first hour or week, then links to how-tos and explanations.
  Avoid one long onboarding document (Opinion).
- **Sections.** Who the team is (one paragraph). What the product does (link to explanation). First
  tutorial. Week-one how-tos. Who to ask.
- **Length.** 300 to 700 words plus links (Opinion).
- **Lifespan.** Living. Check it against a new hire's first day each quarter (Opinion).

### 2.15 README (area Overview)

- **Purpose.** Orient a first-time reader: what the area is, who it is for, which pages it holds.
- **Quadrant.** Orientation only. Link out.
- **Sections.** One-sentence purpose. Page list with one-line descriptions. Owner and where to ask.
- **Length.** 100 to 300 words (Opinion).
- **Lifespan.** Living. Update the page list when a page is added or removed.

### 2.16 Changelog and release notes

- **Purpose.** Tell users and maintainers what changed in each version, in terms they can act on.
- **Quadrant.** Reference for the version list. A single release note reads like a how-to for
  upgrading.
- **Standard.** Keep a Changelog 1.1.0: written for people; an entry for every version; group changes
  by type; latest version first; versions and sections linkable. Types: Added, Changed, Deprecated,
  Removed, Fixed, Security ([Keep a Changelog](https://keepachangelog.com/en/1.1.0/)).
- **Rules.** Partial changelogs mislead readers; "any important changes should be mentioned"
  ([Keep a Changelog](https://keepachangelog.com/en/1.1.0/)).
- **Length.** One screen per release (Opinion).
- **Lifespan.** Frozen per release. Keep an Unreleased section live until the cut.

```
## [Unreleased]
## [1.2.0] - 2026-12-11
### Fixed
- <Symptom the user saw, now fixed.>
```

### 2.17 FAQ

- **Purpose.** Answer common questions. Do not write one page for them. GDS: FAQs compete with the
  main content in search, so users choose between duplicates ([GDS, 2013](https://gds.blog.gov.uk/2013/07/25/faqs-why-we-dont-have-them/)).
  plainlanguage.gov: read all the questions, group them by topic, and write headings around what the
  reader needs ([plainlanguage.gov](https://plainlanguage.gov/guidelines/web/avoid-faqs/)).
- **Advice (Opinion).** For each question, find the page that owns the answer and add a heading
  phrased as the question. A "Common questions" list at the foot of a how-to is fine for one-line
  answers.

```
## Can I move an issue after it is closed?
Yes. <One or two sentences.>
```

### 2.18 User help article

- **Purpose.** Help a user do one task in the product.
- **Quadrant.** How-to (task) or reference (one field or setting).
- **Reader.** Scans for the step or the field name.
- **Sections.** Title as the user's goal. One-sentence summary. Steps with UI labels in bold. What
  to expect. Related articles.
- **Length.** 150 to 500 words (Opinion).
- **Lifespan.** Living. Search for each changed UI label on every release.

### 2.19 API reference

- **Purpose.** Let an integrator call the API correctly.
- **Quadrant.** Reference, with a tutorial and how-tos for common calls.
- **Sections per endpoint.** Method and path. Purpose. Auth. Parameters. Request and response
  examples. Errors. Pagination and rate notes.
- **Length.** 100 to 300 words per endpoint plus examples (Opinion).
- **Lifespan.** Living and generated where possible ([Diataxis reference](https://diataxis.fr/reference/)).

### 2.20 Research note

- **Purpose.** Record what was investigated, how, what was found and what is still open.
- **Quadrant.** Not documentation. Settled findings move to explanation or reference.
- **Sections.** Question. Date. Method. Sources (linked). Findings (each cited). Open questions.
  Decision it informed. Confidence.
- **Length.** 1 to 4 pages (Opinion).
- **Lifespan.** Frozen at its date. Add dated notes for later findings.

### 2.21 Retrospective

- **Purpose.** Learn from a period of work: keep, change, stop.
- **Quadrant.** Not documentation.
- **Sections.** Period and participants. Keep. Change. Actions with owner, due date and tracker link.
  No blame, the same rule as postmortems.
- **Length.** One page (Opinion).
- **Lifespan.** Frozen after the session.

## 3. Other page types a team wiki holds

Quadrant calls and lifespans here are Opinion.

| Type | Quadrant | Purpose | Lifespan |
|---|---|---|---|
| Project brief or charter | Not documentation | Why the project exists, scope, owner, success measure | Frozen at start; dated updates |
| System overview | Explanation | How the parts fit; links to ADRs | Living |
| Component catalog entry | Reference | What it is, owner, dependencies, runbook link | Living |
| Working agreement or handbook | Explanation + how-to | How the team reviews, releases, handles on-call | Living |
| Release checklist | How-to | Ordered steps to ship | Living |
| Weekly status update | Not documentation | What changed, next, blocked | Frozen on posting |
| Vendor or tool evaluation | Not documentation | Options, criteria, the pick | Frozen on decision |
| Goals (OKR) page | Not documentation | Outcomes, owners, measures for a period | Frozen at period end |
| Troubleshooting page | How-to | Symptom, cause, fix for a known problem | Living |
| Security or data-handling policy | Reference | Rules, owner, review date | Living, reviewed on date |

## 4. Page hierarchy and naming

- **Nest by the reader's question**, not by the author's team. A reader who asks "how do I rotate the
  key" looks under Security (Opinion).
- **One Overview per area.** It says what the area covers and links its children (section 2.15).
- **Three levels deep at most** under the workspace (Opinion). Before a fourth level, make a sibling
  area.
- **Group by area; let the title carry the type through its form.** "Rotate the key", "ADR 12: Use
  Postgres for queues". No "How-to:" prefixes on titles that already name the goal.
- **Name pages with the words a reader searches for.** Avoid "Notes", "Misc", "Thoughts", and dates
  alone. Put a date in the title only on records.
- **Number records and never reuse numbers.** ADRs, RFCs, postmortems. Nygard asks for this; Oxide
  and Rust assign numbers at acceptance or PR time ([Nygard](https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions),
  [Oxide RFD 1](https://rfd.shared.oxide.computer/rfd/0001)).
- **One topic per page.** Split when a page serves two readers, two quadrants, or two topics a reader
  may need alone (Opinion).
- **Link, do not copy.** Each fact lives in one page (Opinion).
- **Open each page with its type and status.** One line under the title: "How-to. Living. Owner:
  name. Last checked: date." An agent uses this to decide whether to trust the page (Opinion).

## 5. Decision table: "I want to write X, which type?"

| I want to write... | Type | Quadrant | Lifespan |
|---|---|---|---|
| A guided first experience for a feature | Tutorial | Tutorial | Living, tested |
| Steps for one task I already know | How-to | How-to | Living |
| A list of every field, option or endpoint | Reference | Reference | Living |
| Why the system works this way | Explanation | Explanation | Living |
| A technical choice and its reason | ADR | Not documentation | Frozen after accepted |
| A change I want reviewed before building | RFC or design doc | Not documentation | Frozen after decided |
| The build plan for a decided change | Implementation plan | Not documentation | Living, then frozen |
| What a feature does and how we know it worked | PRD or spec | Not documentation | Living until shipped |
| What a term means | Glossary | Reference | Living |
| What to do when an alert fires | Runbook | How-to | Living, tested |
| What went wrong and how we stop a repeat | Postmortem | Not documentation | Frozen when published |
| What we decided in a meeting | Meeting notes + decision log | Not documentation | Frozen |
| How a new person starts | Onboarding page | Tutorial + links | Living |
| What an area is and what it holds | README or Overview | Orientation | Living |
| What changed in each version | Changelog | Reference | Frozen per release |
| Answers to common questions | No page: put each answer in its owning page | Varies | Varies |
| How a user does a task in the product | Help article | How-to | Living |
| How a developer calls the API | API reference + tutorial | Reference + Tutorial | Living, generated |
| What we found when we looked into a question | Research note | Not documentation | Frozen |
| What went well or badly this period | Retrospective | Not documentation | Frozen |
| How a component is built | System overview or catalog entry | Explanation or Reference | Living |

When two rows fit, pick the row whose reader comes first. An on-call reader is in a hurry; a
postmortem reader wants the causes.

## 6. Lifespan rules

- **Living**: tracks the product. Give it an owner and a last-checked date.
- **Frozen**: records a moment. Edit only the status line, and link the replacement. ADRs, RFCs,
  postmortems, meeting notes, research notes, retrospectives.
- **Living, tested**: runbooks and tutorials. Run them on a schedule; a failing run is a bug.

## 7. Length and tone at a glance

| Type | Length (words unless noted) | Tone |
|---|---|---|
| Tutorial | 500 to 1,500; 5 to 12 steps | Second person, guided |
| How-to | 150 to 600 | Imperative |
| Reference | As long as the entity | Flat, neutral |
| Explanation | 600 to 2,000 | Plain, discursive |
| ADR | 150 to 500 (ceiling two pages) | "We will ..." |
| RFC | 3 to 10 pages | Persuasive, fair |
| Runbook | One or two screens | Literal |
| Postmortem | 1 to 3 pages | Factual, blameless |
| Glossary entry | One or two sentences | Exact |
| Changelog entry | One line | Past tense, user effect |

Lengths are Opinion unless section 2 cites a source for the rule.

## 8. Anti-patterns and complaints

- **FAQ page.** Questions have no order; readers scan every item ([plainlanguage.gov](https://plainlanguage.gov/guidelines/web/avoid-faqs/),
  [Johnson](https://idratherbewriting.com/2017/06/23/why-tech-writers-hate-faqs/)).
- **Tutorial that explains.** Explanation blocks the learner ([Diataxis](https://diataxis.fr/tutorials/)).
- **How-to that lists every button.** Defined by tool operations, these offer little value
  ([Diataxis](https://diataxis.fr/how-to-guides/)).
- **Reference that instructs.** Reference must stay neutral ([Diataxis](https://diataxis.fr/reference/)).
- **Large documents.** "Nobody ever reads large documents"; they are "never kept up to date"
  ([Nygard](https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions)).
- **Design doc that reads like a manual.** A sign it may not be needed ([Neward](https://research.tedneward.com/architecture/design-docs)).
- **RFC without a deadline or decider.** A "long email" (practitioner note, [Critical Path](https://buttondown.com/critical-path/archive/an-rfc-without-a-deadline-and-a-decider-is-just-a/)).
- **Blame postmortem.** Blame "removes the confidence to escalate" ([Google SRE, ch. 15](https://sre.google/sre-book/postmortem-culture/)).
- **Unreviewed postmortem.** Might as well never have existed (same source).
- **Partial changelog.** Misleads readers ([Keep a Changelog](https://keepachangelog.com/en/1.1.0/)).
- **Edited accepted ADR.** Erases why the decision was made; supersede it instead.
- **Mixed quadrants.** The most common problem the Diataxis site names: tutorials with explanation,
  how-tos with theory.

## 9. How other apps do it

Not researched in this pass. Next step: one search each for Linear, Jira, GitHub, Notion and
Shortcut, covering their page and doc templates and their AI page-writing features. Until then, the
skill should not claim how any of them works.

## 10. Use in the Denrei skill

- Put the decision table (section 5) first: classify, then write.
- Give each type its template (section 2) and length (section 7). Keep templates short.
- Require the type-and-status line (section 4) on every page the agent creates.
- Do not create FAQ pages. Send the answer to the page that owns it.
- A new domain term goes to `GLOSSARY.md` before the wiki glossary.
- Keep Denrei's issue-only rule (links in relations, not the body) out of page templates; it does not
  govern wiki pages.

## 11. Sources

1. Diataxis, Tutorials. https://diataxis.fr/tutorials/
2. Diataxis, How-to guides. https://diataxis.fr/how-to-guides/
3. Diataxis, Reference. https://diataxis.fr/reference/
4. Diataxis, Explanation. https://diataxis.fr/explanation/
5. Diataxis, home page. https://diataxis.fr/
6. Michael Nygard, "Documenting Architecture Decisions", 15 Nov 2011. https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions
7. MADR (Markdown Any Decision Records). https://adr.github.io/madr/
8. ThoughtWorks Technology Radar, "Lightweight architecture decision records". https://www.thoughtworks.com/radar/techniques/lightweight-architecture-decision-records
9. Olaf Zimmermann, "Y-Statements". https://medium.com/olzzio/y-statements-10eb07b5a177
10. Oxide, RFD 1, "Requests for Discussion". https://rfd.shared.oxide.computer/rfd/0001
11. Malte Ubl, "Design Docs at Google". https://www.industrialempathy.com/posts/design-docs-at-google/
12. Ted Neward, "Design docs". https://research.tedneward.com/architecture/design-docs
13. Rust RFCs, README and RFC Book. https://rust-lang.github.io/rfcs/
14. Basecamp, "Shape Up". https://basecamp.com/shapeup
15. Google SRE book, ch. 15, "Postmortem Culture: Learning from Failure". https://sre.google/sre-book/postmortem-culture/
16. PagerDuty, "What is a runbook?". https://www.pagerduty.com/de/resources/automation/learn/what-is-a-runbook/
17. Keep a Changelog 1.1.0. https://keepachangelog.com/en/1.1.0/
18. GDS blog, "FAQs: why we don't have them", 25 Jul 2013. https://gds.blog.gov.uk/2013/07/25/faqs-why-we-dont-have-them/
19. plainlanguage.gov, "Avoid FAQs". https://plainlanguage.gov/guidelines/web/avoid-faqs/
20. ISO 704:2022, Terminology work, principles and methods. https://www.iso.org/standard/79077.html
21. Gergely Orosz, "RFCs and design docs", Pragmatic Engineer. https://newsletter.pragmaticengineer.com/p/rfcs-and-design-docs?open=false
22. Critical Path, "An RFC without a deadline and a decider is just a long email". https://buttondown.com/critical-path/archive/an-rfc-without-a-deadline-and-a-decider-is-just-a/
23. Tom Johnson, "Why tech writers hate FAQs", I'd Rather Be Writing, 23 Jun 2017. https://idratherbewriting.com/2017/06/23/why-tech-writers-hate-faqs/

# Epics: how to write the description

Scope: the body of an epic (Denrei's word for a group of issues that ship one outcome). Linear calls these projects, Jira calls them epics, GitHub uses milestones. Covers the description, the status updates that follow it, links to issues and plan pages, and the name.

## TL;DR

- Open every epic with the outcome in one sentence: who changes, what they can do after, how we know. No feature list in the first line.
- Write five short parts in this order: Goal, Scope, Non-goals, Success measure, Slices. Each fits on a screen. Use the Shape Up rule that appetite (the time budget) is part of the problem.
- Name what is out of scope. A no-go in the body stops the same argument from coming back every sprint.
- Put the success measure as a number or a yes/no check the reader can run. "Faster" is not a measure.
- List the slices as links to issues with a one-line purpose each. The issues hold the detail; the epic holds the map.
- Never rewrite the body to show progress. Keep the body as the stable plan, and post dated status updates with a health signal and three fields: what changed, what is next, what is at risk.
- Keep the epic's "why" and "done" stable. Change scope only by editing the non-goals and slices, and say so in an update.
- Close the epic when its success measure is met or consciously dropped, not when the last issue closes.
- Name an epic after the outcome in plain words, not after a codename or the team. Two epics with the same name is a defect.
- Keep it under about 250 words for the body. Anything longer belongs in a linked plan page.

## Findings

### Shape Up pitches (Basecamp)

Shape Up's pitch is the closest published template to an epic description. Basecamp names five ingredients that a pitch "always" includes: Problem, Appetite, Solution, Rabbit holes, No-gos ([Basecamp, Shape Up ch. 6](https://basecamp.com/shapeup/1.5-chapter-06)).

- Problem: "the raw idea, a use case, or something we've seen that motivates us to work on this."
- Appetite: "how much time we want to spend and how that constrains the solution." Basecamp says appetite is "another part of the problem definition," and that stating it "prevents unproductive conversations" ([same](https://basecamp.com/shapeup/1.5-chapter-06)).
- Solution: "the core elements" in a form "easy for people to immediately understand." Basecamp uses rough sketches, not full specs.
- Rabbit holes: "details about the solution worth calling out to avoid problems." Basecamp's example is one line that fixes a URL decision, "spelling it out patches a potential rabbit hole" ([same](https://basecamp.com/shapeup/1.5-chapter-06)).
- No-gos: "functionality or use cases we intentionally aren't covering to fit the appetite or make the problem tractable" ([same](https://basecamp.com/shapeup/1.5-chapter-06)).

Shape Up's core rule is "fixed time, variable scope." An appetite "starts with a fixed amount of time and ends with a design"; an estimate "starts with a design and ends with a number" ([Shape Up glossary and chapters, via search summary](https://basecamp.com/shapeup/1.2-chapter-03)). For Denrei this means the epic states the time box and the scope gives way, not the date.

Shape Up's pitches are short documents posted as messages. One Basecamp example is a pitch titled with a one-week appetite that opens with a customer case and has a section "Looking for a 1-weeker" ([Shape Up ch. 6](https://basecamp.com/shapeup/1.5-chapter-06)).

**Opinion:** Shape Up is written for a bet made once, before the work. An epic is a living container, so keep Shape Up's problem, appetite, and no-gos, and add a status line that Shape Up does not have.

### Linear project descriptions and updates

Linear's own docs describe two parts. A project update "consist[s] of a health indicator that provides high-level signal of the current state and a rich text description for deeper insights into status, challenges, and next steps." Health options are On track, At risk, and Off track ([Linear docs, Initiative and project updates](https://linear.app/docs/initiative-and-project-updates)).

Linear's "How we run projects" interview gives the planning rules:

- A project is multiple people working on it for more than about two weeks. "We try to make it very obvious what the definition of being done with a project means" ([Linear, How we run projects, 2023](https://linear.app/now/how-we-run-projects-at-linear)).
- Specs give "situational awareness." They say "in what context this was a good idea," the problems, and "related problems or downstream issues" ([same](https://linear.app/now/how-we-run-projects-at-linear)).
- Specs are "concise specs (1-2 pages) outlining our key product and technical decisions" ([same](https://linear.app/now/how-we-run-projects-at-linear)).
- Each project lead writes "a weekly update with a summary of the current state of the project and what's top of mind." Format varies: "Some are short and more high-level, others are longer and more technical" ([same](https://linear.app/now/how-we-run-projects-at-linear)).
- Milestones carry different "definitions of being done" for stages, such as closed beta versus public release ([same](https://linear.app/now/how-we-run-projects-at-linear)).
- Reminders are configurable. An overdue project's health icon shows it, and an update is "one reminder cycle + 3 days overdue" before the icon turns gray ([Linear docs](https://linear.app/docs/initiative-and-project-updates)).

These come from Linear's own product, so they show intent, not outcomes.

### Jira epics

Atlassian defines an epic as "a large body of work that can be broken down into a number of smaller stories." It says "Scope is flexible, based on customer feedback and team cadence" ([Atlassian, Agile epics](https://www.atlassian.com/agile/project-management/epics)). Atlassian gives no required description template on that page.

Practitioner guidance from Atlassian Community and vendors agrees on the same gaps:

- Define scope and a goal before creating the epic. A vague title like "Website Redesign" with no measurable goal or stated reason "leads to scope creep" ([Atlassian Community, Value-Driven epics](https://community.atlassian.com/forums/App-Central-articles/Your-Jira-Epics-Are-Lying-to-You-A-Radical-Guide-to-Value-Driven/ba-p/3128509)).
- A description should cover "business value, objectives, and scope" ([Usersnap](https://usersnap.com/blog/how-to-create-epics-in-jira/)).
- Close epics when they are complete, to keep reporting accurate ([Praecipio](https://www.praecipio.com/resource/articles/best-practices-for-jira-epics)).
- Use epics for grouping under a larger goal; small stories can stand alone ([Atlassian, Epics, stories and initiatives](https://www.atlassian.com/agile/project-management/epics-stories-themes)).

### Outcome versus output

Atlassian's split: "Shipping a feature on time is an output... Providing value is an outcome," for example fewer support tickets ([Atlassian, via search summary](https://www.atlassian.com/software/jira/product-discovery/resources/handbook/outcomes)). Itamar Gilad's critique is that most output roadmaps "contain no goals" and that the fix is to plot company goals first ([Gilad, itamargilad.com](https://itamargilad.com/?p=2605)). Marty Cagan's position, as quoted secondhand, is that a quarterly theme beats "a somewhat random collection of features," but that some dates are real commitments that belong on the roadmap ([ProductPlan summary of Cagan](https://productplan.com/learn/outcome-driven-roadmaps)).

**Opinion:** The epic body should state the outcome. The slices are outputs, and they belong below the outcome as the means, not as the goal.

### Amazon working backwards (PR/FAQ)

The PR/FAQ is a future-dated press release plus an FAQ. The press release states the customer benefit; the FAQ carries "a candid assessment of how expensive and challenging the work will be" ([Bryar and Carr, Working Backwards, via search summary](https://www.goodreads.com/notes/55297149-working-backwards/9985015-bryan/1ae3cccc-38ad-408a-9dc0-853c9ec75af3)). A good PR/FAQ "honestly and accurately assesses dependencies" ([Working Backwards excerpt, via search summary](https://www.goodreads.com/notes/55297149-working-backwards/9985015-bryan/4fc4bff6-fbce-47c6-b600-485b1f17e5ab)). Secondary guides say the press release is "a few paragraphs, always less than one page" ([Amazon PR/FAQ summary, unverified](https://www.aboutamazon.com/md/news/workplace/an-insider-look-at-amazons-culture-and-processes)). I did not confirm the one-page rule from Amazon's text.

Use the short form only: the customer sentence and the FAQ questions that a sceptical reader asks (cost, risk, what is not included). Skip the full press release and quotes.

### Length and reader time

I found no study that measures how long readers spend on epic bodies. The usable guidance is the practitioner length caps above: Linear's 1-2 page spec and Basecamp's pitch as a single screen-sized post. **Opinion:** under 250 words for the epic body, with links carrying the rest.

### Why epics and projects fail

- The Standish CHAOS reports list "incomplete requirements, changing requirements, and unclear objectives" among top factors in challenged projects ([PMI summary of Standish](https://www.pmi.org/learning/library/project-failure-avoid-mistakes-8235)). The 1999 report names underestimating complexity and changing requirements ([1999 CHAOS report, PDF](https://wwwbroy.in.tum.de/lehre/vorlesungen/vse/WS2004/1999_Standish_Chaos.pdf)). Its figures (16.2% success) are widely quoted but contested: a CACM article notes that the findings' validity "has been questioned" ([CACM, Software project risks](https://cacm.acm.org/research/software-project-risks-and-their-effect-on-outcomes)). The surveys ask executives for opinions rather than measuring projects.
- A CACM study of 500+ PMI-member projects found execution risk "twice as important" as scope and requirements risk in explaining process outcome. When scope risk is high, execution must be managed to prevent a weak product ([CACM, Research and Advances](https://cacm.acm.org/research/software-project-risks-and-their-effect-on-outcomes)).
- PMI practitioner guidance: adding scope "without testing it against the business case" is "the easiest way to sink a project" ([PMI, Scope change control](https://www.pmi.org/learning/library/scope-control-projects-you-6972)).

Read together: vague goals, unstable scope, and unmanaged change are the most-cited causes. The evidence is mostly practitioner-based, so use the structure as a guard, not as proof.

### Naming

I found no sourced guidance on epic names. **Opinion:** Use "<Outcome for who>" or "<verb> <object>" with 3-6 words, such as "Editors can paste images". Avoid codenames, team names, quarter names and version numbers in the title; put dates in a status update or a due date field.

## Recommended template for Denrei

Target: 150-250 words in the body, five headings, no table of counts.

```
# <Outcome in 3-6 words>

**Outcome:** <who> can <do what> by <when or release>. <One sentence on why now.>

## Scope
- <What is in, in one line each>

## Non-goals
- <What is out, and the reason in a few words>

## Success measure
- <Number or yes/no check, and where it is read>

## Slices
- [DEN-123](link) <purpose in plain words>
- [DEN-124](link) <purpose>

Plan: [plan page](link)
```

Status updates (posted as comments or project updates, never edits to the body):

```
Health: On track | At risk | Off track, <date>
Changed: <what moved since the last update>
Next: <the next two things, each with an owner>
Risk: <blocker or open question, or "none">
```

What to leave out:

- Background history and meeting notes. Link them.
- Team rosters, counts of issues or percentages beside headings. Denrei's UI rules forbid tally badges, so the body should not repeat them.
- Full specs, data models, and API shapes. Link the plan page.
- Decision logs. Use `memory_record` for decisions.
- Repeated copies of child issue text.

## Anti-patterns and user complaints

- Epics that never end. Practitioners describe epics that "never truly get done" and stay open on boards ([Atlassian Community, Value-Driven epics](https://community.atlassian.com/forums/App-Central-articles/Your-Jira-Epics-Are-Lying-to-You-A-Radical-Guide-to-Value-Driven/ba-p/3128509)). Complaint.
- Done states that do not propagate. A user reports reopening "~40 Closed Epics just to Mark them as Done" to clear the epic panel ([Atlassian Community, Jira questions](https://community.atlassian.com/forums/Jira-questions/Old-JIRA-Epics-already-Done-have-recently-showed-up-in-my/qaq-p/2779704)). Complaint.
- Status that drifts from child work. Users report epic progress that does not update when child issues change ([Atlassian Community, Epic progress not updating](https://community.atlassian.com/t5/Jira-questions/Epic-Progress-not-updating/qaq-p/2045525)). Complaint about tooling; the body text itself was not covered by any source I found.
- Overcomplicated model. A long-time Jira user calls the epic model overcomplicated, citing duplicate fields such as summary and epic name ([Atlassian Community, Why are epics overly complicated](https://community.atlassian.com/t5/Jira-discussions/Why-are-epics-overly-complicated/m-p/2050716)). Complaint.
- Vague epics. Titles like "Website Redesign" with no goal produce scope creep ([Atlassian Community](https://community.atlassian.com/forums/App-Central-articles/Your-Jira-Epics-Are-Lying-to-You-A-Radical-Guide-to-Value-Driven/ba-p/3128509)). Vendor view.
- Status theatre. Long activity lists in updates. TutsPlus warns the natural tendency is "to list everything you did" ([TutsPlus, status reports](https://business.tutsplus.com/tutorials/how-to-write-better-status-reports--cms-23479)). Vendor view.
- Next steps without owners. Atlassian says stakeholders should have "no doubt as to what the next steps are," with owner and due date ([Atlassian, project status report](https://www.atlassian.com/blog/project-management/how-to-write-a-project-status-report)). Vendor view.
- Hidden risk. LogRocket: stakeholders want to know "what challenges came up... and if the team needs any help" ([LogRocket](https://blog.logrocket.com/product-management/how-to-write-an-effective-progress-report)). Vendor view.

## How other apps do it

- Linear: project has a description (a document with inline comments, linked issues and milestones), plus dated updates with a health signal and reminders for leads ([Linear docs](https://linear.app/docs/initiative-and-project-updates)). Updates go to Slack. Linear's own team writes weekly.
- Jira: epic has a summary, a description and an epic name field. No required body template. Roadmap and status come from child work ([Atlassian](https://www.atlassian.com/agile/project-management/epics)).
- GitHub: milestones carry "a user-provided description... which can include information like a project overview, relevant teams, and projected due dates," plus a completion percentage computed from issues ([GitHub Docs](https://docs.github.com/en/issues/using-labels-and-milestones-to-track-work/about-milestones)). The percentage is the only automatic health signal, and it does not say whether the goal is met.
- Basecamp Shape Up: pitches with five ingredients, posted once, then a team bets on them ([Shape Up ch. 6](https://basecamp.com/shapeup/1.5-chapter-06)).
- Notion, Asana, ClickUp: generic status-report templates with the same fields: summary, status, next steps, risks ([Asana, status reports](https://asana.com/resources/how-project-status-reports); [ClickUp](https://clickup.com/blog/project-status-report/)). I did not check their current project templates in depth.

## Sources

1. Basecamp, Shape Up, Chapter 6 "Write the Pitch": https://basecamp.com/shapeup/1.5-chapter-06
2. Basecamp, Shape Up, Chapter 3 (fixed time, variable scope and appetite): https://basecamp.com/shapeup/1.2-chapter-03
3. Linear docs, Initiative and project updates: https://linear.app/docs/initiative-and-project-updates
4. Linear, How we run projects at Linear (2023): https://linear.app/now/how-we-run-projects-at-linear
5. Atlassian, Agile epics: https://www.atlassian.com/agile/project-management/epics
6. Atlassian, Epics, stories and initiatives: https://www.atlassian.com/agile/project-management/epics-stories-themes
7. Atlassian Community, Your Jira Epics Are Lying to You: https://community.atlassian.com/forums/App-Central-articles/Your-Jira-Epics-Are-Lying-to-You-A-Radical-Guide-to-Value-Driven/ba-p/3128509
8. Usersnap, How to create epics in Jira: https://usersnap.com/blog/how-to-create-epics-in-jira/
9. Praecipio, Best practices for Jira epics: https://www.praecipio.com/resource/articles/best-practices-for-jira-epics
10. Atlassian Product Discovery handbook, Outcomes: https://www.atlassian.com/software/jira/product-discovery/resources/handbook/outcomes
11. Itamar Gilad, output roadmaps: https://itamargilad.com/?p=2605
12. ProductPlan, Outcome-driven roadmaps (Cagan quotes): https://productplan.com/learn/outcome-driven-roadmaps
13. Bryar and Carr, Working Backwards (excerpt notes): https://www.goodreads.com/notes/55297149-working-backwards/9985015-bryan/1ae3cccc-38ad-408a-9dc0-853c9ec75af3
14. Working Backwards excerpt on dependencies: https://www.goodreads.com/notes/55297149-working-backwards/9985015-bryan/4fc4bff6-fbce-47c6-b600-485b1f17e5ab
15. Amazon, An insider look at Amazon's culture and processes: https://www.aboutamazon.com/md/news/workplace/an-insider-look-at-amazons-culture-and-processes
16. PMI, Project failure: 12 mistakes to avoid (Standish summary): https://www.pmi.org/learning/library/project-failure-avoid-mistakes-8235
17. Standish Group 1999 CHAOS report (PDF): https://wwwbroy.in.tum.de/lehre/vorlesungen/vse/WS2004/1999_Standish_Chaos.pdf
18. CACM, Software project risks and their effect on outcomes: https://cacm.acm.org/research/software-project-risks-and-their-effect-on-outcomes
19. PMI, Scope change control: https://www.pmi.org/learning/library/scope-control-projects-you-6972
20. Atlassian Community, Old Jira epics already Done: https://community.atlassian.com/forums/Jira-questions/Old-JIRA-Epics-already-Done-have-recently-showed-up-in-my/qaq-p/2779704
21. Atlassian Community, Epic progress not updating: https://community.atlassian.com/t5/Jira-questions/Epic-Progress-not-updating/qaq-p/2045525
22. Atlassian Community, Why are epics overly complicated: https://community.atlassian.com/t5/Jira-discussions/Why-are-epics-overly-complicated/m-p/2050716
23. TutsPlus, How to write better status reports: https://business.tutsplus.com/tutorials/how-to-write-better-status-reports--cms-23479
24. Atlassian, How to write a project status report: https://www.atlassian.com/blog/project-management/how-to-write-a-project-status-report
25. LogRocket, How to write an effective progress report: https://blog.logrocket.com/product-management/how-to-write-an-effective-progress-report
26. GitHub Docs, About milestones: https://docs.github.com/en/issues/using-labels-and-milestones-to-track-work/about-milestones
27. Asana, How to write a project status report: https://asana.com/resources/how-project-status-reports
28. ClickUp, Project status report: https://clickup.com/blog/project-status-report/

## Gaps

- No study measures reader comprehension or reading time of epic or project descriptions.
- The Standish figures are contested and based on surveys.
- Amazon's one-page PR/FAQ limit and FAQ conventions are from secondary guides; the book and Amazon's own pages were not read in full.
- Linear's project-description guidance is from its docs and interview, not from a full docs page; the project-overview page returned 404.
- Naming advice is opinion.

# Writing issues that people and agents can act on

Scope: bugs, tasks, features and sub-issues in Denrei. Companion to the other slices of the agent-writing research.

## 1. TL;DR

- Title: a verb plus the object, in plain words, short enough to scan in a list. Say what changes, not the area ("Fix duplicate sync on reconnect", not "Sync issues").
- Body: state the problem or the outcome in one to three sentences first. Anyone should know the task from that alone.
- Write acceptance criteria as observable checks. Use a short checklist for most work. Use Given/When/Then only for behavior that a test will run.
- Cover the error paths, not only the happy path. Stack traces and exact steps to reproduce are what developers ask for most in bugs.
- For an agent, add the files to touch, what must not change, and the commands that prove it is done. Missing these is the main cause of drift.
- Keep priority, status, owner, labels, parent, epic and relations in fields. Never repeat them in the body.
- One issue, one deliverable. Split when the work needs two reviews or two releases.
- Do not write empty template headings. A section with nothing to say is noise. Delete it.
- Do not summarize user feedback. Quote it.
- Write the issue as if the reader has not seen the conversation that created it. Link to deeper context instead of pasting it.

## 2. Findings

### 2.1 Bug reports: what makes them useful

- Bettenburg et al. surveyed developers and users of Apache, Eclipse and Mozilla (466 responses) and found a mismatch: users supply information that developers rarely need most. The items developers rate as most helpful (steps to reproduce, stack traces, test cases) are also the hardest for users to provide. Source 1, Source 2.
- The same study built CUEZILLA, a tool that rates report quality and suggests what is missing. It predicted quality correctly for 31-48% of reports. Source 1.
- Later work on bug report elements reported that, on average, over 70% of bug reports lack all important elements. Source 3 (secondary, from search summary; verify before quoting).
- Implication for Denrei: a bug needs the observed behavior, the expected behavior, the exact steps or input, the version or commit, and the error text or stack trace. Anything else is optional.

### 2.2 Issue titles

- Search-friendly titles name the object and the change. GitHub search can limit a query to the title, so a title is what people find later. Source 4.
- Titles should be easy to scan in lists and boards. Linear asks for "short and simple issue titles that directly state what the task is." Source 5.
- Prefixes such as `[Bug]` duplicate the type field. Do not add them when the issue type is already a field. Opinion, based on the W3C discussion in Source 4, which notes that labels do not travel with a mention.
- Opinion: a verb-first title is the most reliable form for tasks ("Add", "Fix", "Remove", "Split"). For bugs, a symptom title ("Board hides cards after a move") helps search more than a guessed cause.

### 2.3 Descriptions

- Linear says descriptions should be optional, not required, and may hold context and links to deeper discussion. Source 5.
- Linear says an issue "should describe a task with a clear, defined outcome" and that a non-task "doesn't belong in the issue tracker." Source 5.
- Linear says to include "as much as you need to share to perform the task and communicate relevant information to the team." Source 5. This is the length rule: the reader's need sets the length.
- Linear says to quote user feedback directly for feature requests and bug reports, not summarize it. Source 5.

### 2.4 User stories and their format

- Linear does not write user stories. It calls them "a cargo cult ritual" that "obscures the work to be done." Source 5. This is a position from a vendor that sells an alternative, so treat it as a viewpoint.
- The Connextra form ("As a <role>, I want <goal>, so that <benefit>") came from a London team around 2001. Critics say teams fill it by reflex, so the role is often "a user" and the benefit is repeated text. Sources 6, 7.
- Dalmijn's critique, as cited in a vendor article, names the result "user fairytales": stories written after the feature is chosen. Source 7 (secondary).
- Alternatives include Job Stories ("When <situation>, I want <motivation>, so I can <outcome>") and Larman's hypothesis form. Source 6 (secondary).
- Opinion: for agents, the role clause adds nothing. The useful part is the situation and the outcome. Use one sentence of situation and one of outcome. Skip the template.

### 2.5 INVEST and sizing

- Bill Wake's INVEST (2003): Independent, Negotiable, Valuable, Estimable, Small, Testable. He introduced it as a checklist for judging stories, not a required format. Source 8.
- Martin Fowler puts a small story at a few person-days, so several fit in one iteration. Source 8 (secondary).
- Wake later revised the letters. Sources disagree on the revision (Estimable replaced by a focus on value, or "Scalable"). Do not quote the revised letters without checking Wake's own article. Source 8.
- Opinion: for a Denrei task, size is "one change one reviewer can read in one sitting." That matches the Denrei rule for a diff size limit better than a days count.

### 2.6 Acceptance criteria

- Given/When/Then gives one testable scenario per behavior. It fits automated tests and is the basis of BDD. Source 9.
- A checklist is easier to read for mixed audiences and covers non-behavior items (docs updated, migration reversible, no new dependency). Sources 9, 10 (practitioner sources; no controlled study found).
- Practitioners often use both: GWT for behavior that a test will check, a checklist for the rest. Source 9.
- The UK government technology blog adopted GWT for acceptance criteria and defines Given as the starting state, When as the event and Then as the outcome. Source 11 (secondary).
- Opinion: in Denrei, use GWT only where the repo has a test that will run that scenario. Otherwise use a checklist of observable results. Keep error paths in the list.

### 2.7 Issues written for coding agents

- GitHub's guidance for the Copilot coding agent: give a clear problem description, state the acceptance criteria (for example, whether unit tests are expected), point to the files to change, and say how to build and test. Source 12.
- GitHub says to treat the issue as a prompt and check whether it would produce the code you need. Source 12.
- GitHub advises against tasks that are complex, sensitive, ambiguous or for learning. Source 12.
- Community guidance adds: state what the agent must not change (for example, the database schema), and name existing utilities and patterns to reuse. Source 13 (secondary summary).
- An arXiv study (Sayagh, Dec 2025) defines 32 issue-quality criteria. It links well-scoped issues with implementation guidance and pointers to artifacts to a higher chance that the agent's pull request is merged. Its model reports a median AUC of 72%. Source 14. The full criteria list was not retrieved; read the paper before citing specific items.
- Opinion: the three checks an agent most needs are: the files or symbols, the done-when commands, and the list of things it must not change.

### 2.8 Forms and templates

- GitHub issue forms are YAML files in `.github/ISSUE_TEMPLATE`. Required top-level keys are `name`, `description` and `body`. `validations.required` blocks submission until a field is filled. Optional keys set `labels`, `assignees`, `title`, `type` and `projects`. Source 15. Fields that set labels, assignees and type belong in the form, not in the body text. This supports the rule that triage data lives in fields.
- Opinion: a form suits bug intake from people. For agent-written issues, a short free-text body with fixed headings is enough. A form forces empty fields to be filled with filler.

### 2.9 Sizing and splitting

- Split when the work has two reviews, two releases, or two owners. Keep a single deliverable as one issue, with sub-issues only for steps that can be tested apart (Source 12 advises single-feature issues for agents).
- Opinion: a bug and its fix are one issue. A feature with a data model, an API and a UI is an epic with three issues, each able to pass its own checks.

## 3. Recommended structure for Denrei

Fields (never in the body): status, priority, labels, assignee, epic or parent, relations (blocks, related, duplicate).

Body, in this order. Leave out any section that has no content.

1. Outcome (1-3 sentences). What is true when the work is done, or what the bug does and should do. Target: 20-60 words.
2. Context (0-3 sentences or a link). Why now. Link the plan page or the report; do not paste it. Target: under 60 words.
3. Acceptance criteria (3-7 items). Observable results, including one error path. Use GWT lines only for behavior a test will run. Target: under 120 words.
4. Scope (2-4 bullets). "In" and "Out". Name what must not change. Target: under 50 words.
5. Pointers (for agent work only). Files or symbols to read or change, existing code to reuse. Target: under 60 words.
6. Done when (for agent work only). The exact commands and the manual check, for example "`just verify` passes; the board shows the card after reload on 375 px and 1280 px." Target: under 40 words.

Length targets by type:

- Bug: 80-200 words. Add steps to reproduce, expected and actual, version, and the error text.
- Task: 60-200 words.
- Feature: a short issue of 100-250 words that links to the plan page. Do not copy the whole plan.
- Sub-issue: the parent's outcome in one line, then its own criteria.

Leave out: a background essay, a list of every related issue (use relations), a "Notes" heading with nothing in it, emojis and progress counts, a persona line that adds no fact, and repeated acceptance text from the parent.

Denrei conflict to resolve: the repo rule that each sliced issue carries plan parts (behavior, acceptance criteria, code references, checks, traps) asks for more than the Linear advice. Opinion: keep it, but enforce it as the six sections above, each filled with facts. Length follows what the agent needs, not a fixed word count.

Example, a task:

> Title: Show the saved-at time after a pasted block
>
> Outcome: After a paste or drop, the editor shows "Saved 12:04" in the footer within one second.
>
> Acceptance criteria:
> - Paste saves pending edits before the paste applies.
> - If the save fails, the footer shows the error text and the paste is kept in the editor.
> - Works in light and dark, at 375 px and 1280 px.
>
> Out: no change to autosave timing.
>
> Pointers: the paste handler in the editor module; reuse the existing save call.
>
> Done when: `just verify` passes; the screenshot check is in the PR.

## 4. Anti-patterns and complaints

- Template bloat. People skip long templates and fill them with filler. The Linear page calls the user-story template "a cargo cult ritual" and says it "obscures the work." Source 5.
- AI-written issues. Maintainers report issue counts spiking with near-duplicate and nonsensical reports, which costs evaluation time and can bury real issues. Source 16 (news summaries of maintainer posts; complaints).
- Maintainers asked GitHub for a way to block Copilot-generated issues and PRs, because the origin of a Copilot-created issue is not reliably shown in the UI or API. Source 16 (complaint).
- Fake or duplicate feature requests and security reports are a repeat complaint from Curl, Airflow and others. Source 16 (complaint).
- Format misuse. Critics say the Connextra form is forced onto work that has no user, which produces stories that read as filler. Source 6, 7 (critique).
- Summaries that replace quotes lose the user's words, so the team argues about a paraphrase. Source 5.
- Opinion: the most common agent failure is an issue that names a goal and leaves out the files, the constraint and the check, so the agent rewrites more than the task needed. Source 12 names this risk through its advice to state files, tests and constraints.

## 5. How other apps do it

- Linear: "Write issues not user stories." Short titles, optional descriptions, a task with a defined outcome, quotes for feedback. No built-in template required. Source 5.
- GitHub: issue forms (YAML) with required fields and auto-labels; copilot coding agent guidance on problem, acceptance criteria, files and build/test instructions. Sources 12, 15.
- Shortcut and Jira: not checked in this pass. Jira community threads show users asking for good title conventions and disagreeing on them. Source 17 (complaint-level, not verified).
- Sayagh's paper implies that issue quality can be scored and linked to merge outcome, which suggests a short checklist an agent can run before it starts. Source 14.

## 6. Sources

1. Bettenburg et al., "What Makes a Good Bug Report?", FSE 2008. Abstract and findings: https://www.st.cs.uni-saarland.de/publications/details/bettenburg-tr-2008
2. Same work, publisher record (ACM DOI 10.1145/1453101.1453146): https://research.vu.nl/en/publications/what-makes-a-good-bug-report/
3. Later study on bug report elements (summary via search; verify the original before quoting): https://research.vu.nl/en/publications/what-makes-a-good-bug-report-2/
4. GitHub search docs (title qualifier) and a W3C issue discussion on titles and labels: https://docs.github.com/en/search-github/searching-on-github/searching-issues-and-pull-requests ; https://github.com/w3c/w3c.github.io/issues/98
5. Linear, "Write issues not user stories": https://linear.app/method/write-issues-not-user-stories
6. Connextra format and alternatives (Wikipedia, "User story"): https://www.wikipedia.org/wiki/User_story ; Job Stories and critique summaries via https://www.javacodegeeks.com/?p=19704
7. Critique of the template: Scrum.org "user stories sometimes do more harm than good": https://www.scrum.org/resources/blog/user-stories-sometimes-do-more-harm-good ; Antony Marcano on the template: https://antonymarcano.com/blog/2016/08/
8. INVEST: Wikipedia https://en.wikipedia.org/wiki/INVEST_(mnemonic) ; Martin Fowler, "User Story" https://www.martinfowler.com/bliki/UserStory.html
9. Given/When/Then vs checklists (practitioner sources): https://thedigitalprojectmanager.com/project-management/given-when-then-acceptance-criteria/ ; https://itx.com/?p=963
10. Acceptance criteria as checklists (Scrum Alliance): https://resources.scrumalliance.org/article/need-know-acceptance-criteria
11. GOV.UK, "Creating better acceptance criteria for user stories": https://technology.blog.gov.uk/2015/03/04/creating-better-acceptance-criteria-for-user-stories/
12. GitHub Docs, "Get the best results" (Copilot coding agent): https://docs.github.com/en/copilot/tutorials/coding-agent/get-the-best-results
13. Community guidance on agent issues (secondary summary; GitHub Copilot tips): https://github.github.io/awesome-copilot/learning-hub/using-copilot-coding-agent
14. Sayagh, "What Makes a GitHub Issue Ready for Copilot?", arXiv 2512.21426: https://arxiv.org/abs/2512.21426
15. GitHub Docs, "Syntax for issue forms": https://docs.github.com/en/communities/using-templates-to-encourage-useful-issues-and-pull-requests/syntax-for-issue-forms
16. Maintainer complaints about AI-generated issues and PRs: https://www.theregister.com/2024/12/10/ai_slop_bug_reports/ ; https://www.theregister.com/2026/02/03/github_kill_switch_pull_requests_ai/ ; https://socket.dev/blog/oss-maintainers-demand-ability-to-block-copilot-generated-issues-and-prs
17. Jira community threads on title naming (not read in full): https://community.atlassian.com/t5/Jira-articles/How-to-write-a-useful-Jira-ticket/ba-p/2147004

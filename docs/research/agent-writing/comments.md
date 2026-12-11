# Comments and status updates: research for the Denrei agent skill

Scope: comments on issues, epics and pages; progress, blocked, done and handoff notes written by agents; project status updates. Sources are numbered at the end. **Opinion** marks my judgment, not a sourced claim.

## TL;DR

- Open every comment with the bottom line: the state, the health word, or the ask. Put detail after it. ([1], [2])
- Use one label per comment when the kind is not obvious: `question`, `suggestion`, `issue`, `nitpick`, `note`, `praise`. Mark blocking versus non-blocking. ([1])
- Post a comment only when it adds a fact the reader cannot get from the body or the timeline. Never post "+1", "still working", or a log. ([3], [4], [5])
- Keep one living status per subject. Edit or replace it when it changes; do not stack a new comment for each step. ([6], [7])
- Give a status a health word from a fixed set: On track, At risk, Off track. Say why in one line. ([8])
- Write a handoff as a self-contained note: what is done, what is left, where it lives, the open decision, the next action. ([2], [9])
- Mention a person only when you need their action. One owner per mention. **Opinion** ([10])
- A decision made in a thread goes into a decision record (a comment with a fixed prefix, or project memory), and the body links to it. ([2], [11])
- Resolve a thread only when its point is addressed. Do not resolve another person's thread unless they asked you to. ([12])
- Keep a bot-style comment short. Users and maintainers leave tools that post many low-value comments. ([6], [13], [14])

## Findings

### 1. What makes a comment useful

- Conventional Comments gives the format `<label> [decorations]: <subject> [discussion]`. The label says what kind of comment it is, the subject says the main message, and the discussion holds the reasoning and next steps. The site says labels make the intent clear and prompt the reviewer to be more actionable. It also says a machine can parse the result. ([1])
- The suggested labels are `praise`, `nitpick`, `suggestion`, `issue`, `todo`, `question`, `thought`, `chore` and `note`. Decorations include `blocking` and `non-blocking`. The site warns that a long list of decorations hurts readability. ([1])
- Its rule for `issue` is to pair it with a `suggestion`. If you are not sure a problem exists, ask a `question` instead. ([1])
- Google's review guide says comments should be about the code, never the developer. It says to explain why a suggestion matters, and to label severity, so authors do not treat every comment as mandatory. Its examples of severity are "Nit", "Optional" and "FYI". ([2])
- Google's guide for authors says: when a reviewer does not understand code, fix the code or add a code comment first. A reply in the review tool does not help the next reader. ([3])
- Google's guide says people learn from praise too. It asks reviewers to name what was done well. ([2])
- GitHub's reaction study on 2.5 million issues and 9.7 million comments found that reactions reduce comments that contain only an emoji. Issues with reactions took longer to handle and had longer discussions. ([15])
- A follow-up study on pull requests found reactions do not always reduce noise. In a manual check of 20 cases, 8 still had noisy discussion after reactions. ([16])
- GitHub said in 2016 that it added emoji reactions to quiet "contentless" comments such as "+1". ([17])

### 2. Comment or edit or new issue

- Google's author guide says the fix for a confusing piece of code is a clearer name or a code comment, and only a reply in the review tool when neither works. The principle: put lasting facts where the next reader will look. ([3])
- Linear separates the two. A project update is a structured report with a health indicator and a rich-text body. Comments on an update go in a thread under it, and the author and thread participants get notified. ([8])
- Basecamp's hill chart keeps one position per work list and saves a snapshot each time someone moves a dot. Managers see history without asking for it. Annotations and boosts sit on the snapshot, not in a long thread. ([18])
- **Opinion**: a body holds the current truth (goal, acceptance criteria, decisions, status). A comment holds a dated event or a discussion. A new issue holds new work found along the way. Do not put new scope in a comment.

### 3. Progress, blocked, done and handoff notes

- GitHub's Copilot coding agent posts a "started work" event and a "finished work" event on the pull request timeline. It keeps the pull request title and body updated as it works. Detailed reasoning stays in session logs, outside the thread. This is a pattern worth copying: short lifecycle events in one place, detail elsewhere. ([19], [20])
- Linear shows the latest update on the overview page and older ones under an Updates tab. It has one structured report per interval, not a stream of small posts. ([8])
- Linear's update tool auto-adds progress details only when overall progress has changed by more than 2 percent since the last update. The rule keeps routine updates from carrying noise. ([8])
- Basecamp says hill chart status is "generated, not computer generated". A person judges where a list sits. Basecamp also warns that a dot that will not move means the list is badly defined: split it. ([18])
- **Opinion**: an agent's blocked note should be one comment that states the blocker, the question, who can answer, and what is paused. Post it once. Repost only when the answer arrives or the state changes.

### 4. Status health

- Linear uses three health indicators: On track, At risk and Off track. The latest update sets the project's health. ([8])
- Linear also marks a project whose update is overdue. Its health icon reflects the missed update, and a project that stays overdue turns grey. ([8])
- Productboard describes Off track as work that is in trouble and unlikely to ship on time. Plane describes it as a state with significant blockers or delays. ([21], [22])
- Basecamp's hill chart is not a metric. It is a person's judgment of uncertainty versus execution. ([18])
- **Opinion**: a health word needs a reason. "At risk: API key not provided, due Friday" is useful. "At risk" alone is not.

### 5. Mentions and threads

- I did not find a GitHub doc on @mention notification rules. Treat the mention rule below as **Opinion**.
- GitHub's review docs say to update the code, push a commit, then mark the conversation resolved so reviewers see what is done. Anyone with write access can resolve it. ([12])
- **Opinion**: mention one person, and only when you need their action. Do not mention a list of people for an FYI. Use a thread reply to point at a status instead.

### 6. Noise: what users and maintainers complain about

- A CSCW 2021 study interviewed 21 people (maintainers, contributors, bot developers). It found noise is a central problem with bots on pull requests. The main sources were verbosity, too many actions, and tasks nobody asked for. ([13])
- The same study says noise overloads and distracts developers, and it affects both human talk and the workflow. ([13])
- He and colleagues analyzed 1,823 GitHub projects and surveyed developers. Teams start with aggressive dependency updates, then get overwhelmed by notifications, and then reduce interaction or drop the tool. 11.3 percent of projects had deprecated Dependabot. ([23])
- A 2026 Register article quotes a Go library maintainer who called Dependabot a "noise machine" and recommended turning it off. This is opinion from one maintainer. ([24])
- The Register also reported a Godot maintainer who said AI slop pull requests are "draining and demoralizing". ([25])
- Sonar's Gitar team wrote that existing AI review tools spammed their pull requests with low-signal comments, and that when a pull request floods with bot comments, developers read them less. It is a vendor post. ([6])
- A G2 reviewer of CodeRabbit wrote that the tool "sometimes becomes unstoppable" and generates useless comments. This is one user review. ([26])
- CodeRabbit's knowledge base documents YAML settings to cut verbosity and nitpicks. The vendor says excess verbosity distracts reviewers from real design, logic and performance issues. ([27])
- Devin's bot setting controls whether it answers other bots' comments, not how much it writes. Its docs warn that answering all bots can make endless loops with review bots. ([14])
- A vendor-side write-up says default AI review setups often post 40 or more low-value comments per pull request, covering formatting, docstrings and naming. This is anecdote from a secondary source. ([28])

### 7. What the complaints ask for

The complaints are about volume and relevance, not about the existence of comments. Requests, in order of frequency across the sources:

1. Fewer comments. One living summary rather than a thread of updates. ([6])
2. Comments only when they are actionable or new. ([6], [13])
3. Ability to turn the noisy parts off. ([27], [14])
4. No unrequested tasks. ([13])
5. Comments that go away when the problem is fixed. ([6])

## Recommended structure for Denrei

Denrei already has comments, page revisions, issue bodies and project memory. Use them this way.

### Status comment (routine progress)

Target: 30 to 80 words. Post only when the state changes, or on the interval the project sets.

```
<health word>: <one-sentence bottom line>.

Since last update:
- <fact>
- <fact>

Next:
- <action, owner>

Blocked on: <what, who can answer>   (only if blocked)
```

Health words: On track, At risk, Off track. Write the health in words and a text label, never color alone. ([8], house rule in AGENTS.md)

### Agent lifecycle comments

- **Start** (only when someone waits or the work takes more than a few minutes): one line. "Started: plan is X, expect a PR by Y." (**Opinion**)
- **Blocked**: one comment, 40 to 100 words. Blocker, question, who can answer, what is paused. Do not repost until the state changes. (**Opinion**)
- **Done**: one comment, 20 to 60 words. Result, link to the change, what a reviewer should check. Then close the issue. (**Opinion**; the issue closes per the Denrei tracking rule.)
- **Handoff**: 100 to 150 words. Done, left, where files and branches are, open decision, next action. It must read without the earlier thread. ([3], [9])

### Decision record

When a thread settles a decision, the agent writes one comment starting with `decision:` (or uses `memory_record` for project memory, per AGENTS.md). It holds the decision, the reason, and the option rejected. The body links to it. Length: 40 to 80 words. (**Opinion**; the prefix is an example, not a shipped convention.)

### Labels for review comments

Use the Conventional Comments labels only where they change what the reader does: `issue` (paired with a `suggestion`), `question` (unsure), `nitpick` (non-blocking), `praise` (at least one per review, sincere). Skip the decorations unless the reader must know blocking status. ([1])

### What to leave out

- "+1", "agree", "thanks" as a standalone comment.
- Still-working heartbeats. The timeline already shows activity.
- Tool output, full logs, long diffs. Link to them.
- A restatement of the issue body.
- More than one comment per subject per hour unless a state changed. (**Opinion**)
- Mentions of people who do not need to act.

## Anti-patterns and user complaints

- Low-signal bot comments that bury the one useful finding. ([6], [13], [26])
- Verbosity and unrequested tasks. ([13])
- Notification fatigue that ends in dropping the tool. ([23], [24], [25])
- Comments that repeat each other across pushes instead of updating one. ([6])
- Defensive or combative replies in the thread. Google: "That is a serious breach of professional etiquette that will live forever in the code review tool." ([3])
- Explaining confusing code in a reply instead of fixing it. ([3])
- Status updates that are a count of finished checkboxes. Basecamp says a hill position is a judgment, not a tally. ([18])

## How other apps do it

- **Linear**: project and initiative updates with a health indicator (On track, At risk, Off track); one update per interval; reminders for the owner; overdue projects show a missed-update state; progress details added only after a 2 percent change; comments under updates; Slack sync. ([8])
- **Basecamp**: hill charts per to-do list; snapshots in history; annotations and boosts on updates; "generated, not computer generated" status; automatic check-in questions on a schedule. ([18], [29])
- **GitHub**: emoji reactions to reduce contentless comments; resolve-conversation on review threads; Copilot coding agent posts start and finish events and keeps the pull request body current. ([15], [12], [19])
- **Conventional Comments**: labels and decorations for review feedback. ([1])
- **Google**: explicit severity labels; praise; explain why; fix code before replying. ([2], [3])
- **CodeRabbit**: YAML controls for verbosity and nitpicks. ([27])
- **Devin**: bot-comment setting, default ignore, with a warning about loops. ([14])
- **Gitar (Sonar)**: one living dashboard comment that moves down on a new push, removes itself when done, and can be set to a single comment per pull request. Vendor claim. ([6])
- **Jira, Notion, Shortcut**: not verified in this pass. Left for the tracker-comparison slice.

## Sources

1. Conventional Comments. https://conventionalcomments.org/
2. Google eng-practices, reviewer guide, "How to write code review comments". https://google.github.io/eng-practices/review/reviewer/comments.html
3. Google eng-practices, developer guide, "How to handle reviewer comments". https://google.github.io/eng-practices/review/developer/handling-comments.html
4. Wessel et al., "Don't Disturb Me: Challenges of Interacting with Software Bots on Open Source Software Projects", arXiv 2103.13950 (CSCW 2021). Abstract only. https://arxiv.org/abs/2103.13950
5. Borges, Brito, Valente, "Beyond Textual Issues: Understanding the Usage and Impact of GitHub Reactions", arXiv 1910.00188. Abstract only. https://arxiv.org/abs/1910.00188
6. Sonar blog, "AI Code Review Without the Comment Spam" (vendor post about Gitar), January 2026. https://www.sonarsource.com/blog/ai-code-review-without-the-comment-spam/
7. Search summary: Linear project updates docs (fetched text under the same page). https://linear.app/docs/initiative-and-project-updates
8. Linear docs, "Initiative and Project updates". https://linear.app/docs/initiative-and-project-updates
9. Linear docs, "Initiative and Project update comments" (section of 8).
10. **Opinion** on mention rule; no source found. No URL.
11. Denrei AGENTS.md, Tracking and Tooling sections. Local file: /home/alex/workspace/denrei/AGENTS.md
12. GitHub docs, "Resolving reviews". https://docs.github.com/en/enterprise-cloud@latest/pull-requests/concepts/resolving-reviews
13. Wessel et al. (CSCW 2021), as in 4. Findings on noise come from its abstract and search summary.
14. Devin docs, "Bot comment settings". https://docs.devin.ai/product-guides/bot-comment-settings
15. Borges et al. (2019), as in 5.
16. Son et al., "More Than React: Investigating the Role of Emoji Reaction in GitHub Pull Requests", arXiv 2307.07111. Search summary only. https://arxiv.org/pdf/2307.07111
17. GitHub blog, "The State of the Octoverse: communicating with emoji on GitHub", 2018. Search summary only. https://blog.github.com/2018-12-07-octoverse-emoji-on-github
18. Basecamp, "Hill Charts: See where projects really stand". https://basecamp.com/hill-charts
19. GitHub changelog, "Copilot coding agent keeps pull request titles and bodies up to date", 2025-07-30. Search summary only. https://github.blog/changelog/2025-07-30-copilot-coding-agent-keeps-pull-request-titles-and-bodies-up-to-date
20. GitHub docs, "Reviewing a pull request created by Copilot". Search summary only. https://docs.github.com/en/copilot/how-tos/agents/copilot-coding-agent/reviewing-a-pull-request-created-by-copilot
21. Productboard support, "Provide health updates for your features". Search summary only. https://support.productboard.com/hc/en-us/articles/15046240330259
22. Plane docs, "Project updates". Search summary only. https://docs.plane.so/communication-and-collaboration/project-updates
23. He et al., "Automating Dependency Updates in Practice: An Exploratory Study on GitHub Dependabot", arXiv 2206.07230 (IEEE TSE). Search summary only. https://arxiv.org/pdf/2206.07230
24. The Register, Dependabot "noise machine" article, 2026-02-24. Search summary only. https://www.theregister.com/2026/02/24/github_dependabot_noise_machine/
25. The Register, Godot maintainers and AI slop submissions, 2026-02-18. Search summary only. https://www.theregister.com/2026/02/18/godot_maintainers_struggle_with_draining/
26. G2, CodeRabbit reviews. Search summary only. https://www.g2.com/products/coderabbit/reviews
27. CodeRabbit knowledge base, "YAML Configuration: How to reduce Verbosity and Nitpicks during a Code Review". Search summary only. https://kb.coderabbit.ai/articles/6354480875-yaml-configuration-how-to-reduce-verbosity-and-nitpicks-during-a-code-review
28. Third-party write-up on default AI review setups (secondary, anecdotal). Not cited with a URL in this pass; treat as weak.
29. Basecamp, Shape Up, chapter on hill charts and progress. Search summary only. https://basecamp.com/shapeup/3.4-chapter-12
30. BLUF (bottom line up front), Wikipedia. Search summary only. https://en.wikipedia.org/wiki/BLUF_(communication)
31. Holloway, "Say the Most Important Thing First". Search summary only. https://www.holloway.com/g/great-founders-write/sections/say-the-most-important-thing-first

Notes on the evidence: sources 1 to 6, 8, 12, 14, 18 and 27 were read in full or as abstract. Sources marked "search summary only" were seen as search results, not opened. Source 28 is anecdotal. No source found an explicit complaint about Copilot's own progress comments being verbose; the closest is the pattern that detail sits in session logs.

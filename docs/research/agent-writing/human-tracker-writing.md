# Tracker text that reads like a person wrote it

Scope: how strong teams write issues, epics, status updates and comments that people scan fast, how they state a failure plainly, and how the humanizer skill compares with the Denrei agent skill's writing rules. Companion to `issues.md`, `epics.md` and `comments.md` in this folder. **Opinion** marks my judgment, not a sourced claim.

## 1. TL;DR

- Open with a plain sentence that says what this is and why it matters. Detail comes after. No tracker or guide below asks for a form at the top. ([1], [3], [4])
- Good bug templates ask questions in plain words ("I expected to see this happen", "Instead, this happened") and keep key-value fields for the environment only. ([7], [8])
- Shaped work starts from a story of why the current state fails, and names what is out on purpose. It does not list the tasks. ([5])
- A status update is a health word plus a short written body about where things stand, what is in the way and what comes next. ([2], [6])
- Good incident writing gives the impact in numbers, owns the cause and apologizes without blaming a person. ([9], [10], [11])

## 2. Findings

### 2.1 Issues: lead, then detail

- Linear: "Write short and simple issue titles that directly state what the task is." Descriptions "should be optional" (the page adds "not required") and hold "relevant thoughts or context". "Write only as much as you need to share to perform the task." ([1])
- Linear asks to quote user feedback directly instead of summarizing it, and to link the conversation. ([1])
- Google's CL guide: the first line is "a short summary of specifically what is being done", then the body gives "a brief description of the problem that's being solved, and why this is the best approach", plus shortcomings and links. It calls "Fix bug", "Phase 1." and "Moving code from A to B." inadequate. ([3])
- GitHub: "Good context often explains why the change is needed, what changed, and where reviewers should pay special attention." ([4])
- **Opinion**: all four put the why and the what in prose. None asks for Scope In/Out blocks or a file list. The reader who does the work finds the code.

### 2.2 Bug reports: plain questions, labels only where they help

- The Rust bug template is three plain lines: "I tried this code:", "I expected to see this happen:", "Instead, this happened:". Version data and the backtrace sit below, the backtrace folded away. It also says: "Please do not post LLM generated text in issues... the issue must stand on its own even if the quote is removed." ([7])
- Kubernetes asks "What happened?", "What did you expect to happen?", "How can we reproduce it (as minimally and precisely as possible)?" and "Anything else we need to know?", then fields for version, cloud provider and OS. ([8])
- **Opinion**: the pattern is a short lead, then a few labels a reader scans for (actual, expected, steps), then raw environment data. Key-value lines belong only to the environment, where a reader compares values.

### 2.3 Epics: the story and the no-gos, not the task list

- Shape Up's pitch has five parts: problem, appetite, solution, rabbit holes, no-gos. "The best problem definition consists of a single specific story that shows why the status quo doesn't work." ([5])
- The pitch stays "high level", with "more concreteness" than early notes, and does not "over-specify the design". ([5])
- **Opinion**: the epic body should say what the team has when the epic is done and what is out on purpose. The issue list already shows the scope.

### 2.4 Status updates: a health word and a few sentences

- Linear project updates carry a health value ("On track, At risk, or Off track") and "a rich text description for deeper insights into status, challenges, and next steps". ([2])
- Shape Up: managers "would rather be able to see the status themselves", and talk about stuck work is "less about the person... and more about the work". ([6])
- **Opinion**: four labeled lines (Health, Changed, Next, Risk) turn the body into a form. A health word and three or four sentences carry the same facts and read faster.

### 2.5 Failures: candid, specific, no blame

- The SRE example postmortem opens: "Shakespeare Search down for 66 minutes during period of very high interest in Shakespeare due to discovery of a new sonnet." Impact: "Estimated 1.21B queries lost, no revenue impact." Its "What went wrong" says: "We're out of practice in responding to cascading failure." ([10])
- The SRE book defines blameless: focus on "the contributing causes of the incident without indicting any individual or team for bad or inappropriate behavior." ([9])
- Cloudflare's July 2019 outage post: "For about 30 minutes today, visitors to Cloudflare sites received 502 errors", "At its worst traffic dropped by 82%", "we are incredibly sorry that this incident occurred" and "Our testing processes were insufficient in this case." ([11])
- **Opinion**: candid means the duration, the reach and the cause in plain words, and "my change" when it was yours. It never means "a minor disruption", and it never names a person as the culprit.

## 3. Humanizer compared with the Denrei skill

The humanizer skill ([12]) is built on Wikipedia's "Signs of AI writing" ([13]). The Denrei skill already covered most of its content patterns. The gaps were about voice and format.

Adopted from humanizer:

- Sterile, voiceless text is a tell too. The skill now asks for plain sentences in the writer's own words, with first person for what the agent did.
- Uniform rhythm. Vary sentence length; a run of same-length sentences reads machine-made.
- Inline-header lists and bold overuse, now also applied to comments written as "Field: value" lines.
- Rule of three, false ranges, title case headings, curly quotes, persuasive tropes ("at its core"), subjectless fragments ("No config needed.") and repeated sentence openings.
- Revise by saying the point again, not by patching a flagged phrase.

Dropped or loosened in the Denrei skill:

- The ASD-STE100 framing, the hard 25-word cap on every sentence and the 20-word cap on every step. Kept as "most sentences under 25 words".
- The ban on "-ing" verbs and phrasal verbs ("set up", "look at"). Humanizer bans only "-ing" tails that fake depth, which the skill still bans.
- "Simple tenses only". It forced present simple where a person writes "I'm still writing the tests".
- Fixed comment formats ("Canceled. <Reason>.", "Reopened. Symptom: ... Seen: ...", "Fields in order: ...").

Kept in the Denrei skill, because they keep tracker text short and clear:

- Outcome or ask in the first line, length ceilings, one word for one thing, numbers over adjectives, one hedge with its reason.
- No em or en dashes, no emoji, no openers, closers, recaps or sycophancy.
- Metadata in fields, not in the body.

Humanizer's "personality" section, which welcomes opinions and asides, was left out. It is written for essays and blog posts. Tracker text is technical, so the skill keeps a plain voice and asks for blunt words only about failures.

## 4. Sources

1. Linear Method, "Write issues not user stories". https://linear.app/method/write-issues-not-user-stories
2. Linear Docs, "Initiative and project updates". https://linear.app/docs/initiative-and-project-updates
3. Google Engineering Practices, "Writing good CL descriptions". https://google.github.io/eng-practices/review/developer/cl-descriptions.html
4. GitHub Docs, "Helping others review your changes". https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/getting-started/helping-others-review-your-changes
5. Basecamp, Shape Up, chapter 6, "Write the pitch". https://basecamp.com/shapeup/1.5-chapter-06
6. Basecamp, Shape Up, chapter 13, "Show progress". https://basecamp.com/shapeup/3.4-chapter-13
7. rust-lang/rust, bug report template. https://github.com/rust-lang/rust/blob/master/.github/ISSUE_TEMPLATE/bug_report.md
8. kubernetes/kubernetes, bug report form. https://github.com/kubernetes/kubernetes/blob/master/.github/ISSUE_TEMPLATE/bug-report.yaml
9. Google SRE book, "Postmortem culture: learning from failure". https://sre.google/sre-book/postmortem-culture/
10. Google SRE book, "Example postmortem". https://sre.google/sre-book/example-postmortem/
11. Cloudflare blog, outage of 2 July 2019. https://blog.cloudflare.com/cloudflare-outage/
12. blader/humanizer skill, version 2.10.1. https://github.com/blader/humanizer
13. Wikipedia, "Signs of AI writing". https://en.wikipedia.org/wiki/Wikipedia:Signs_of_AI_writing

Notes on the evidence: sources 1 to 11 were read on 2026-12-11; quotes are from those pages. Source 12 was read from the local install. Source 13 was not opened; it is cited through source 12.

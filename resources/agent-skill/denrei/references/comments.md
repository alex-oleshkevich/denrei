# Comments: kinds, examples and review batches

Post a comment only to record a state change, answer a direct question, link a review or post a correction.
Do not duplicate Denrei activities, they already register some information.

## Started

Post it only if your plan differs from the issue. One sentence, at most 25 words.

Good: `Started. The plan differs: I fix the ledger writer first, because the refund screen reads its output.`

Bad: `I'm now beginning to look into this issue and will analyze the codebase to understand the problem.`

## Blocked

Post it once, when you cannot go on. Fields in order: blocker key, exact question, who can answer, what is paused. At most 80 words. Add the relation first. For a question to a person, create the assigned blocking issue first (see the workflow in `SKILL.md`).

Good: `Blocked on ABC-14: which currency do refunds use? Dana Lee can answer.`

Bad: `I've hit a snag and could use some help figuring out the next steps. Let me know if anyone has thoughts!`

## Done

Post it before you move the issue to Done. Fields in order: Changed, Checked, Not checked, Follow-ups. At most 80 words. Omit an empty field. Do not write "Changed: none" or "Not checked: nothing". Checked lists only checks that ran. If no check ran, do not post Done: the issue stays In Progress. File follow-ups first, so the comment names their keys.

Good: `The issue was fully implemented. Here is what's was done:
    - refunds post to the ledger in the order currency. 
    I also filed follow-up tasks: 
    - ABC-31 Issue title`

Bad: `All done! I successfully implemented a robust solution that handles refunds seamlessly. Let me know if you have any questions.`

## Handoff

Post it when you stop before the work is done. Fields in order: Finished, Not done, Where it is, Open decision, Next step. At most 150 words. It must read without the thread.

Good: `Handing off. API and tests are finished. Not done: the settings screen. Where it is: branch refunds-ledger, PR 412. Open decision: the retry limit, ask Dana. Next step: wire the settings form to PATCH /refunds/config.`

Bad: `I made good progress but ran out of time. Things are mostly working. See above for details.`

Then set the delegate and status as the workflow says. A handoff without a named next step is not a handoff.

## Canceled and reopened

Canceled: one sentence, at most 25 words, format `Canceled. <Reason>.`

Good: `Canceled. The provider dropped partial refunds, so this flow has no use.`

Reopened: one sentence, at most 25 words, format `Reopened. <why> <what> <how>.`

Good: `Reopened. refunds in EUR post as USD. Confirmed by ledger entry for order 8812.`

## Reply to a question

Answer in the first sentence. Add the reason in the second. At most 80 words. Reply with `parent_comment_id` set to the top-level comment you answer, so the thread stays together.

Good: `Yes. The ledger uses the order currency, because finance reports per order.`

Bad: `Great question! Let me explain how the ledger works.`

## Review comments

Write the review on the pull request, as one review and not one comment per finding. On the Denrei issue, post only one line with the link: `Review: <link>`. If no pull request exists, post the whole review as one Review comment on the issue. This is the one review that Rule 3 of `SKILL.md` lets you post.

In the review, put one labeled line per finding, at most 150 words in all. Open with the verdict.

Labels:

- **blocker**: a defect that must change before merge. Pair it with a suggestion.
- **issue**: a defect that does not block. Pair it with a suggestion.
- **suggestion**: a change you propose, with its reason and with the proposed code, it it applies
- **question**: you are unsure. Ask. Do not assert.
- **nit**: a small point that does not block.

Example:

```
Changes requested: one blocker. The ledger change is sound.
blocker: the retry loop in `post_refund` never stops when the provider returns 400. I suggest stopping on 4xx and report the body.
question: should a refund of 0.00 be rejected or ignored?
nitpick: rename `amt` to `amount`.
```

Rules for reviews:

- Name the code, not the person.
- Give the reason for each suggestion.
- Praise one thing, but only if it is true and specific.
- Mention a person only when you need their action, and mention one person per ask.
- Resolve nothing that another person raised, unless they asked you to.
- Use reactions instead of one-word comments or to enforce your expression.

## Leave these out

- "+1", "agree" or "thanks" as a whole comment.
- Still-working heartbeats. The timeline already shows activity.
- Tool output, logs and long diffs. Link to them.
- A restatement of the issue body.
- A decision. Record it with `memory_record`, and link the issue as `source_issue`.

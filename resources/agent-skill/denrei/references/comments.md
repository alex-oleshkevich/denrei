# Comments: kinds, examples and reviews

Post a comment only to record a state change, answer a direct question, link a review, post a correction or give the proof of a live check. Denrei already logs changes to status, assignee, delegate, relations and criteria as activity, so a comment never repeats them ("Moved to In Progress", "Added ABC-14 as a blocker").

Write each comment as a short note to a teammate, in your own words. Each kind below says what the comment must cover, then shows a good and a bad example. The good examples show the tone. Do not copy their wording, and do not turn them into "Field: value" lines.

## Started

Post it only if your plan differs from the issue. One sentence, at most 25 words.

Good:

```
I'm starting with the ledger writer instead of the refund screen, because the screen only shows what the ledger books.
```

Bad:

```
I'm now beginning to look into this issue and will analyze the codebase to understand the problem.
```

## Blocked

Post it once, when you cannot go on, after you add the relation. In a Denrei session, ask a person with `question_ask` instead. Elsewhere, for a question to a person, first create the blocking issue and assign it to them (see the workflow in `SKILL.md`). In at most 80 words, say which issue blocks you, ask the exact question, name who can answer, and say what waits and what still moves.

Good:

```
I'm blocked on ABC-14: should refunds post in the order currency or the account currency? Dana decides this one. The ledger change waits for her answer, and I'm still writing the refund API tests.
```

Bad, too vague to act on:

```
I've hit a snag and could use some help figuring out the next steps. Let me know if anyone has thoughts!
```

Bad, a form:

```
Blocker: ABC-14
Question: currency?
Who: Dana
Paused: ledger
```

## Proof

Post it once after a live check that passes criteria, before you mark them, and pass its `comment_id` as `evidence_comment_id` to `criteria_update`. One comment can prove several criteria. In at most 80 words, say what you ran and what you saw. To show a picture, call `reference_upload` and `reference_add`, then put `![name](file:<file_id>)` on its own line.

Good:

```
I refunded 12.50 EUR from a EUR order on staging, and the ledger shows 12.50 EUR. A refund of 20.00 on the same order failed with "Refund exceeds the payment."
```

Bad, no facts:

```
Verified, works as expected.
```

## Closing comment

When you open a pull request, move the linked issue to In Review with `issue_update` once every criterion is passed, even if checks are pending. Move it to Done only when the Done step in `SKILL.md` allows it.

Post the comment once all criteria pass. File follow-ups first so you can name their keys. In at most 80 words, say what changed for the reader, which checks ran, which checks you skipped and what you filed. Omit parts that do not apply.

Good:

```
Refunds now post to the ledger in the order currency. Here is what changed:
- the ledger writer takes the currency from the order, not the account
- a refund over the paid amount fails with "Refund exceeds the payment."

I ran the refund tests and refunded 12.50 EUR on staging, and the ledger shows 12.50 EUR. I did not try a refund over 10,000, which goes through approval.

I also filed a follow-up: ABC-31 Cap refund retries.
```

Bad, praise with no facts:

```
All done! I successfully implemented a robust solution that handles refunds seamlessly. Let me know if you have any questions.
```

Bad, a form:

```
Changed: ledger currency. Checked: tests. Not checked: none. Follow-ups: ABC-31.
```

## Handoff

Post it when you stop before the work is done. In at most 150 words, write it so someone who never saw the thread can pick up the work. Say what is finished and what is not, where the work is (branch, pull request, environment), any open decision and who makes it, and the next step. A handoff without a next step is not a handoff.

Good:

```
I'm handing this back. The refund API and its tests are finished, in PR 412 on the `refunds-ledger` branch. The settings screen is not started. One decision is still open: how many times a failed refund retries, and Dana owns it. Once she picks a number, the next step is to connect the settings form to `PATCH /refunds/config`.
```

Bad:

```
I made good progress but ran out of time. Things are mostly working. See above for details.
```

Then set the delegate and status as the workflow says.

## Canceled and reopened

Canceled: one sentence, at most 25 words, that says why the work no longer makes sense.

```
Canceling this: the payment provider dropped partial refunds in March, so this flow has nothing to call.
```

Reopened: at most 25 words on what broke and how you saw it.

```
Reopening: EUR refunds post as USD again. Order 8812 refunded 40 EUR this morning, and the ledger booked 40 USD.
```

## When something broke

If your work broke something, say so plainly and own it. Give the impact in numbers (who, what, how long), the cause, what you did, and what happens next. Use strong, direct words for a serious failure. Never soften it, and never blame a person. Post it as the Reopen comment or as a correction.

Good:

```
My migration in PR 418 broke checkout for every EU customer for 40 minutes, from 14:05 to 14:45 UTC. It dropped the default currency, so every EUR order failed validation. I reverted it at 14:44. The fix ships again only with a test that places an EUR order.
```

Bad:

```
We experienced a minor disruption that may have impacted some users. The issue has been mitigated.
```

## Correction

Start with "Correction:", name the comment you fix, and state the right fact.

```
Correction to my closing comment: the refund test ran on staging, not production. Production is still unchecked.
```

## Reply to a question

Answer in the first sentence and give the reason in the second. At most 80 words. Reply with `parent_comment_id` set to the top-level comment you answer, so the thread stays together.

Good:

```
Yes, the ledger uses the order currency. Finance reports per order, so the account currency would not match their totals.
```

Bad:

```
Great question! Let me explain how the ledger works.
```

## Review comments

Write the review on the pull request as one review, not one comment per finding. On the Denrei issue, post one line with the link, such as "Review: <link>". If no pull request exists, post the whole review as one comment on the issue. This is the one review that rule 3 of `SKILL.md` lets you post.

Open with the verdict. Then give each finding its own short paragraph, at most 150 words in all, led by one of these labels:

- **blocker**: a defect that must change before merge. Pair it with a suggestion.
- **issue**: a defect that does not block. Pair it with a suggestion.
- **suggestion**: a change you propose, with its reason and, if it applies, the proposed code.
- **question**: you are unsure. Ask, do not assert.
- **nit**: a small point that does not block.

Example:

````
Changes requested, one blocker. The ledger change itself looks right.

Blocker: `post_refund` retries forever when the provider answers 400, so one bad refund stalls the whole queue. Stop on any 4xx and keep the provider's message:

```rust
if status.is_client_error() {
    return Err(RefundError::Rejected(body));
}
```

Should a refund of 0.00 fail, or do nothing?

nit: `amt` reads better as `amount`.
````

Rules for reviews:

- Name the code, not the person.
- Give the reason for each suggestion.
- Praise one thing, but only if it is true and specific.
- Mention a person only when you need their action, and mention one person per ask.
- Resolve nothing that another person raised, unless they asked you to.
- On the pull request, react instead of posting a one-word comment.

## Leave these out

- "+1", "agree" or "thanks" as a whole comment.
- Still-working heartbeats. The timeline already shows activity.
- A line that repeats the activity log, such as "Moved to Done" or "Assigned to Dana".
- Tool output, logs and long diffs. Link to them.
- A restatement of the issue body.
- A decision. Record it with `memory_record`, and link the issue as `source_issue`.

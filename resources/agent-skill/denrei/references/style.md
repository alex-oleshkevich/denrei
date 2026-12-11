# Style: banned patterns with rewrites

## Contents

- Rewrites
- More patterns
- Simplified English rules
- Words to swap
- What not to flag
- Self-check pass

## Rewrites

### 1. Openers

- Before: `Great question! I'll now look into why refunds fail.`
- After: `Refunds fail when the order currency differs from the ledger currency.`

### 2. Closers and sign-offs

- Before: `The fix is in PR 412. Let me know if you'd like me to expand on anything. I hope this helps!`
- After: `The fix is in PR 412.`
- If you need an answer, ask one person one question: `Dana, should refunds over 10,000 need approval?`

### 3. Closing recaps

- Before: `...three paragraphs of findings. In summary, the ledger writer is the cause.`
- After: `The ledger writer is the cause.` Then the findings.

### 4. Inflated significance and "-ing" tails

- Before: `The retry limit plays a pivotal role in the reliability of the system.`
- After: `Without a retry limit, one failed refund blocks the queue.`
- Before: `The worker retries three times, ensuring jobs finish and highlighting the value of the limit.`
- After: `The worker retries three times. A job that fails the third time moves to the dead queue.`

### 5. Puffed verbs and AI vocabulary

- Before: `The settings screen serves as the place where admins set the retry limit.`
- After: `Admins set the retry limit on the settings screen.`
- Before: `This change leverages a robust cache to enhance the seamless loading of comprehensive reports.`
- After: `Reports load from a cache. The first load takes 2 seconds, and later loads take 80 ms.`

### 6. Minimizers

- Before: `Just run the migration. It's a simple, quick change.`
- After: ``Run `migrate up`. It adds one column and takes about a second on 100,000 rows.``

### 7. Hedge stacks

- Before: `This could potentially possibly cause issues on some browsers.`
- After: `This may fail on Safari 16. I did not test it.`

### 8. Negative parallelism and tailing negations

- Before: `This is not just a bug fix, it's a rethink of how refunds post.`
- After: `Refunds now post in the order currency.`
- Before: `The form reads the currency from the order, no guessing.`
- After: `The form reads the currency from the order, so the user does not choose it.`

### 9. Padding triplets

- Before: `The new queue is fast, reliable and scalable.`
- After: `The new queue handles 2,000 jobs a second in the load test.`

### 10. Vague sources

- Before: `Users report that refunds are slow, and experts agree.`
- After: `Two users in ABC-40 report refunds that take over a minute.`
- If you have no source, cut the claim.

### 11. Metadata in the body

- Before, in an issue body: `Status: In progress. Priority: High. Depends on ABC-3. Slices: ABC-4, ABC-5.`
- After: nothing in the body. Set the status and priority fields. Run `relation_add {key: "ABC-12", kind: "blocked_by", other: "ABC-3"}`. Give ABC-4 and ABC-5 `parent: "ABC-12"`.

### 12. Process narration and heartbeats

- Before: `Still working on this. I have analyzed the codebase and reviewed the relevant files.`
- After: post nothing. When you have a finding, state it: `The ledger writer ignores the order currency (src/ledger/writer.rs:88).`
- Before, in a page: `The supplied facts contain no commands, so this runbook has gaps.`
- After: leave the step out, and ask the owner for the command in an issue. Never write about your own process, your brief or missing facts in a page, issue or comment.

### 13. Self-reference openers and signposts

- Before: `This issue describes a problem where refunds fail.`
- After: `Refunds fail when the order currency is EUR.`
- Before: `This page aims to explain how to rotate a key.`
- After: `Rotate the API key every 90 days.`
- Before: `Let's dive in. Here's what you need to know about retries.`
- After: `The worker retries a failed job three times, then moves it to the dead queue.`

### 14. Filler and phrasal verbs

- Before: `In order to kick off the sync, figure out which account owns the key.`
- After: `To start the sync, find the account that owns the key.`

### 15. Format noise

- Before: an aside set off with two em dashes, and bold on **three** **different** **phrases**.
- After: the aside in parentheses or after a comma, and bold on one phrase at most.
- Before: an en dash in a range or curly quotes around a term.
- After: the word "to" in the range, and straight quotes.
- Do not rewrite quoted text or error messages.

## More patterns

Each pair shows tracker text.

### 16. Inline-header lists

- Before: bullets that each start with a bold label and a colon: `**Speed:** Speed is improved.`, `**Safety:** Safety is increased.`
- After: `The change loads reports from a cache and checks the currency before it posts.`
- Use a list only for parallel items that carry facts.

### 17. Fragmented headers

- Before: the heading `## Performance`, then `Speed matters.`, then the content.
- After: the heading, then the content. Cut the line that repeats the heading.

### 18. Diff-anchored writing

- Before: `This function was added to replace the old loop, which was slow.`
- After: `This function looks up items in a hash map, so each lookup takes constant time.`
- Write the state of the thing. Write history only in a changelog or a Done comment.

### 19. Staccato drama

- Before: `The queue stalled. No error. No log. No alert. Nothing.`
- After: `The queue stalled and wrote no error, log line or alert.`
- One short sentence for emphasis is fine. A run of them is not.

### 20. Shadowboxing

- Before: `This is not about speed, and I'm not saying the old query is wrong. Still, the new query is better.`
- After: `The new query reads one row where the old query reads 40.`
- Do not defend against an objection that nobody raised. Keep a scope line that does real work, such as "Out: autosave timing."

### 21. Phantom alternatives

- Before: `A tempting fix is to restart the worker on a timer, but that drops jobs. Rotation happens in place.`
- After: `Rotation happens in place, so no job drops.`
- Keep a rejected option if a reader would choose it. Write it as an alternative with its reason, as in an ADR.

### 22. Hyphen pairs

- Before: `The report is high-quality and the method is data-driven.`
- After: `The report is high quality and the method is data driven.`
- Keep the hyphen before a noun: "a high-quality report".

### 23. False ranges

- Before: `The audit covers everything from login to the heart of the ledger.`
- After: `The audit covers login, the ledger and the refund screen.`

### 24. Elegant variation

- Before: `The task fails. The job then retries. The unit of work finally stops.`
- After: `The job fails, retries and stops.`
- Use one word for one thing. Do not cycle synonyms to avoid repeats.

### 25. Other tells

- Conversational openers ("Honestly?", "Here's the thing"): say the point.
- Aphorisms ("Speed is the currency of trust"): state the concrete claim.
- Cutoff and gap-fill text ("details are not publicly available, so she likely..."): write "Not documented", or cut the sentence.
- Sycophancy ("You're absolutely right!"): cut it, and give the answer.

## Simplified English rules

- Before: `The status should be set by the agent once the checks have been run.`
- After: `Run the checks. Then set the status.`
- Before: `Refunds posting failures are being investigated by us.`
- After: `We investigate why refunds fail to post.`
- Before: `If the server rejects the claim, which can happen when another agent holds the issue, stop.`
- After: `If another agent holds the issue, the server rejects the claim. Stop.`
- Before: `Check status and update ticket field.`
- After: `Check the status. Update the field on the issue.`
- Before: `Fix the bug and then add a test and then close the issue.`
- After: `1. Fix the bug. 2. Add a test. 3. Close the issue.`

## Words to swap

- **delve into**: look at, or name the thing
- **leverage, utilize**: use
- **showcase**: show
- **foster, cultivate, enhance**: help, improve, or the specific change
- **robust, seamless, comprehensive, powerful**: the measure ("retries three times")
- **crucial, vital, pivotal, key** as hype: say why it matters, or cut it
- **align with, resonate with**: match, agree with
- **properly, carefully, thoroughly**: the check ("run the test suite")
- **in order to**: to
- **due to the fact that**: because
- **at this point in time**: now
- **it is important to note that**: delete it
- **kick off, figure out, set up** as verbs: start, find, create

## What not to flag

- Plain, dry text with none of the patterns above. Dry is not slop.
- Correct grammar and one "however". A single transition word is fine.
- A scope line that does real work, such as "This page does not cover Windows."
- A real alternative that a reader would choose, with its reason.
- Formal words that are exact ("ostensibly", "constituent").
- Quoted text, titles, error messages and examples where a phrase is the subject.
- One short sentence for emphasis.

Look for clusters of patterns. One hit alone means little.

## Self-check pass

Read the text once as a busy reader. Then run these checks in order.

1. Read only the first line. Does it carry the outcome, the state or the ask? If not, move the sentence that does to the top.
2. Cut every sentence that does not change what the reader does next.
3. Split each sentence over 25 words, and each step over 20.
4. Search for the banned patterns, and rewrite each hit.
5. Search for "just", "simply", "easy", "robust", "leverage" and "In summary".
6. Search for em dashes, en dashes, curly quotes and emoji. Replace each.
7. Check that an issue or epic body states no status, priority, owner, label or dependency. Move each to its field or relation.
8. Check that every issue key and every `[[page:Page title]]` link is correct.
9. Check that no heading is empty and that each heading uses sentence case.
10. Count the words of prose against the ceiling for the type.
11. Ask: what did I claim that I did not check? Say it in the text.

If the text still sounds like a template, the cause is usually step 2. Cut more.

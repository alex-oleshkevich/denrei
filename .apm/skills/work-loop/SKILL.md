---
name: work-loop
description: How to carry a change from start to hand-back in Denrei. Batch related tasks, build the batch, verify it (just verify, a live run of the app in a browser, a security pass for anything reachable from outside), fix findings, at most three rounds, then open the pull request for review and merge. Use for every implementation task, issue or epic, before writing the first line and before saying anything is done.
---

# Work loop

## 1. Batch

Group related tasks into a batch: tasks that touch the same area, share a contract, or can only be
verified together. Unrelated work goes in another batch.

Before starting, read the issue (`issue_get`) and the decisions already recorded (`memory_list`);
record each new decision with `memory_record` the moment it is made. The Specs pages in
Denrei say how the feature behaves, the Stack pages what it is built with and where it goes. A batch with
a new mechanism starts from a plan per `planning`; a feature with a screen starts with
`states-first`.

## 2. Build the batch

Do every task in the batch before verifying any of it. Make surgical edits; rewrite a whole file
only when most of it changes. Copying from the prototype (`../tasktracker/ui`) follows the
UI components pages: port, never paste. Each component goes through `port-component`.

## 3. Verify the batch

Every round runs all of these against the whole batch:

1. **`just fmt`, then `just verify`.** Zero warnings, zero failures.
2. **Live run. Always, before reporting.** Follow the `live-testing` skill. Start the app and use the change the way a person
   would: in a real browser through `brr` for UI, with `curl` for the API. Check both
   themes, keyboard-only use, an empty state, a long list, and a slow network for anything
   visual. Judge each result against the spec and the design, never against the code just
   written. A UI change reported without a screenshot or a quoted run is not done. During the
   live run, the agent sets each of the issue's acceptance criteria to `passed` or `failed` with
   the MCP tool `criteria_update`, from what the run showed.
   - **Never a smoke check.** Run the happy path and the realistic error paths a user hits:
     invalid, empty, duplicate and too-long input, a failed request, a missing permission, a
     double click, back after a delete. Check what the UI shows for each.
   - **Review every screenshot by eye** at 375 and 1280 px, light and dark, for layout breaks,
     clipping, overlap, spacing, contrast and UX bugs (unclear flow, no feedback, dead end).
   - **Test it yourself, end to end.** Create the dev keys, OAuth connections, workspaces,
     data and scripts the test needs, and drive it with `brr`, `curl`, MCP calls and
     `uc -c default` logs. Never ask the user to test. Keys stay out of logs and output and
     are revoked after the run. A blocked route means another tool, not a stop.
3. **Security pass** for every change to auth, tenancy, policies, tokens, webhooks, MCP, file
   uploads or anything an outside client can reach: a read-only reviewer with live probes
   (another workspace's id, a missing scope, an oversized body). Fix each finding in this
   issue.
4. **Record findings**: every failure, warning, wrong output, rough edge or gap against the
   acceptance criteria. Reviewers report correctness and spec gaps; style belongs to the linters.
   Fix every defect in this issue; the hand-off only mentions observations that are not defects.

## 4. Fix and iterate

Fix every finding, then run step 3 again on the whole batch. **At most three rounds.**

## 5. Hand back

- **Still failing after three rounds: stop.** Report what fails, what each round tried, and the
  best hypothesis. Wait for the user.
- **Clean round: run `accept-work`, then open the pull request per AGENTS.md "Finishing"** and
  have it reviewed and merged. Report the pull request, what each round found and fixed, and the
  final evidence (commands and their output, screenshots). The `accept-work` handback does not
  apply to git or issue status here: commit and push your branch, and keep the issue open through
  review (the `denrei` skill sets its status).
- **When the user asks "why"**, answer with concrete inputs and outputs, before and after.

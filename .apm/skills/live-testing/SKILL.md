---
name: live-testing
description: How to live test a Denrei feature on https://dev.denrei.dev, never as a smoke check. Happy and realistic error paths, a vision review of screenshots at 375 and 1280 px in light and dark, layout, readability, accessibility, navigation, power-user keyboard flows, speed budgets, security boundaries, then bugs filed and fixed. Use for every live test, live check, QA pass, UI or UX review on dev, tester brief, or "test it on dev".
---

# Live testing

A live test proves the feature works for a real person on dev. Passing unit tests prove nothing
about layout, flow or speed. A step that did not run is never a pass.

## Hard rules

- Dev only: `https://dev.denrei.dev`. Never prod, never a real account. Users: the Clerk DEV test
  users `epic1-tester+clerk_test@example.com` and `epic2-tester+clerk_test@example.com` (the
  second one for cross-user checks), code `424242`.
- Test it yourself, end to end. Create the workspaces, projects, issues, keys, OAuth clients
  and scripts the test needs. Never ask the user to test or to make a key.
- API keys: the user approved that a tester creates a dev key as the test user and reads it from
  the one-time dialog straight into a `600` file in the session scratchpad. Never print a key,
  never put it in a log, a reply or a comment. Revoke it at the end.
- Name everything you create `LT-<issue>-…` so cleanup can find it. Touch nothing else.
- One browser tester at a time. Parallel testers share one brr client and drive each other's
  tabs. Use your own brr profile (`lt-<issue>`) and pass `tab_id` on every brr call.

## Before the run

1. The change is deployed: merged into `dev` and pushed, then `just deploy-dev`, then `https://dev.denrei.dev/up` answers 200.
2. Read the issue (`issue_get`), its acceptance criteria and the pinned decisions
   (`memory_list {pinned_only: true}`).
3. Write the script: every happy path, every error path below that applies, the boundary
   probes, the speed samples and the screens to shoot.

## Paths to run

Happy paths: each thing the feature lets a person do, by mouse and by keyboard alone.

Error paths a real user hits, with what the UI shows for each:

- empty, whitespace-only, too long, invalid format, duplicate input;
- double click on submit, Enter pressed twice;
- request fails: offline emulation or an in-page fetch stub (brr `block_requests` is broken);
- missing permission: read-only key, member role, another user's item;
- deep link and reload on every screen; unknown id or key in the URL; back after a delete;
  back and forward through the flow;
- two tabs: a change in one shows in the other within 1 s.

Boundary probes (for anything with data): another workspace's id or key returns not found,
a project-scoped key sees nothing outside its projects (no other project names, workspace
labels or Wiki pages), signed out returns 401.

## Vision review

Take screenshots at 375 and 1280 px, in light and dark, of every state: empty, loading, error,
long content, open menus and dialogs. At 375 px also tap every sheet, menu and dialog open, shoot
it, and judge the screen against the page Phone screens §7; add 320 px for horizontal scroll. Open every screenshot and judge it by eye:

- Layout: breaks, clipping, overlap, cut text, misalignment, uneven spacing, horizontal scroll at
  375 px.
- Readability: contrast in both themes, text size, truncation that hides meaning, labels a
  newcomer understands.
- UX: unclear next step, no feedback after an action, dead ends, a jump to another page after
  create (create closes the dialog and the user stays; the new item appears in place).
- Navigation: sidebar and header lead everywhere the user needs; filters and search live in the
  URL and survive reload; the current place is visible.
- House rules: no counters or tally badges ("Active", never "Active 1"), no summaries or
  decorative chrome; menu items are text only (the editor slash menu keeps its icons); list
  pages filter like the Issues page; color always sits beside an icon or text.
- Consistency: the same action looks and works the same on every screen. A defect on one screen
  means checking every screen of that kind.

## Keyboard and accessibility

- Keyboard only: tab order follows the screen, focus is always visible, Escape closes and returns
  focus to the trigger, Enter submits.
- Power users: ⌘K, the `?` sheet, the "···" menu, the right-click menu and the hotkey offer the
  same commands for the same subject. Every hotkey shown works; none fires inside a text field.
- The palette is fully functional. On every screen, list each action a mouse user can take on
  that screen (issue, epic, page, list row, settings, session) and find it in ⌘K. A missing one
  is a bug. The subject's group comes first. Every "New …" (issue, epic, page, project, label,
  invite) works from any screen. Every user or workspace setting that is a switch or a short
  choice can be changed from ⌘K. Go-to reaches every screen, and typing an issue key or title
  finds the issue.
- The `?` sheet is contextual and complete. On each screen, press every key it lists and confirm
  it works. Then press the keys the screen binds (list J/K and row keys, subject keys, G-then
  keys) and confirm each one is listed. A key that works but is not listed is a bug; so is a
  listed key that does nothing.
- Run axe on each screen; every finding above "minor" is a bug.

## Speed

Measure 20 samples and report p50 and p95. Budgets:

- keystroke or click to next frame: 8.3 ms p95; opening a popover, menu or drawer: 16.7 ms p95;
  opening a value picker (status, people, labels, dates and the like): 33.3 ms p95;
  opening a dialog or the command palette: 25 ms p95 (a headless probe has a
  floor near 15 ms, so report the floor beside the number). The kit dialog and menu backdrop
  blur and open animation stay by decision. Headless Chrome has no GPU, so they add about
  25–30 ms to each open there; report that cost beside a dialog or menu number;
- first contentful paint under 1.8 s, largest contentful paint under 2.5 s;
- API reads p95 under 300 ms, writes p95 under 500 ms; live sync within 1 s p95;
- Lighthouse 90 or more in every category on every screen tested.

Watch `just dev-logs` during the run: any error or panic is a bug.

## Findings

- Confirm each finding before filing: steps, expected, actual, screenshot path, how often.
- Search DEN for a duplicate first. File new bugs with `issue_create` in DEN: type bug, labels
  `live-test` plus the area, related to the test issue, a severity. Links go in fields, never in
  the body.
- A finding in the feature under test gets fixed in the same task, then the failed steps run
  again. Only findings outside the task become issues.
- Set each acceptance criterion of the tested issue to passed or failed with `criteria_update`,
  from what the run showed.

## Cleanup

Delete everything named `LT-<issue>-…`, revoke every key, stop and delete your brr profile,
delete your temp files. Report what could not be deleted.

## Report

- A table per area (happy, error, boundary, UI, keyboard, speed): step, PASS or FAIL, evidence.
- Bugs filed (key, one line, severity) and bugs fixed (what changed, retest result).
- Not run, with the reason. Never count it as passed.
- Screenshot paths for every screen and theme.

Before you report, check: both widths and both themes shot and reviewed by eye, error paths run,
keyboard walk done, speed measured, logs read, data cleaned up, keys revoked.

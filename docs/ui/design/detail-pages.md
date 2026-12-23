# Detail pages: one pattern, no duplicate info

Applies to every page with a title: epic, release, app, loop, agent, page, issue. Editors (mockup, page body) and
canvases (plan) keep their own surface but follow rules 1, 5 and 6.

## Detail page pattern

1. **Breadcrumb bar.** Crumbs on the left. The current crumb shows the identifier (issue key, release version),
   not the title the page already shows; a page with no identifier keeps its title there. On the right: at most ONE primary action button, then the `…` menu,
   then notifications. Everything else (pause, history, copy link, planner, changelog, guidance) goes into the `…`
   menu, never next to the primary as extra icon buttons or a second ghost button.
2. **Title block.** Icon + title, and an optional one-line description. No inline chips for date, owner or status.
   A page that has no editable title (app) still shows icon + name; its one meta line may name owner and repo.
3. **At most ONE progress element** under the title (epic: progress bar; release: stage strip). Rollups (deploys per
   environment, critical path) live in the aside, or in a tab, not as a second strip in the hero.
4. **Tabs.** A count only where it is actionable (`Readiness 20`, unread inbox tabs). Never a count that the list
   below it already shows (list header, group header, caption).
5. **Right aside "Properties".** State first, then dates, then people. Pages with no natural aside keep the
   controls in one row under the title. Every fact appears once on the page: if the aside or a tab shows it,
   delete it from the hero. Aside groups never repeat the main column (no "Progress" rows that jump to sections
   that already show their own progress).
6. **Lists** use the same bar: breadcrumb, one primary `New …` ghost button (no filled accent button), tabs,
   then rows under one set of column headers.

## No duplicate info or filler labels

- Every fact once: hero vs aside vs tab vs row. Search the page for the value before adding it a second place
  (dates, owner, version, stage, counts, "N sessions").
- A label must add information. Delete headings over self-explanatory tables, `Status:` prefixes, group titles
  that repeat the page title, `3 runs` under a `Runs` column, and a title like `3 members` over the member list.
- No helper sentence under a control that restates the control. Put real syntax hints in the placeholder, and
  other explanations in a tooltip or `aria-label`.
- Empty states: title says what is missing, description only if it explains something the title does not; no
  button when the header already carries the same action (`New …`, `Add …`).
- Meta under a title is at most 2 lines. More than that means facts belong in the aside.

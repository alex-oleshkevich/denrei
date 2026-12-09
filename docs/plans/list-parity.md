# List parity: shared header, tabs and filters, epic progress ring, delegate avatar

Status: **audit confirmed by the user 2026-12-09** (fix 1-6; for Pages the header, the table header and the tabs). Answers to OQ-1..3 are in section 11.
Prototype root: `../tasktracker/ui/src` (written `proto:` below). Denrei root: repo root.

## 1. Audit

| # | User report | Verdict | Prototype | Denrei |
|---|---|---|---|---|
| 1 | Issue page header differs | CONFIRMED | `proto:routes/-shared/header.tsx:6-28` (`ProjectHeader`: breadcrumb with project icon and link, bell, actions); `proto:routes/$workspace/p/$key/issues.tsx:115-196` (ghost "New issue" with `CollapsibleLabel`, `Toolbar` row: filter, list/board toggle, display options; chips row) | `ui/src/routes/$workspace/projects.$key.$section.tsx:30,36-46`: plain string title "Mobile app / Issues", filled primary button, only `DisplayOptions`; no toolbar row |
| 2 | Epic row has a bar, not a circle; no issue count | CONFIRMED | `proto:features/epics/parts.tsx:283-291` (Issues column, `ProgressRing` + percent); ring `proto:components/app/icons.tsx:207-240` | `ui/src/features/epics/EpicRow.tsx:42` renders `EpicProgress` = `ProgressBar` (`EpicProgress.tsx:1-20`); no count |
| 3 | Epics: no filters, no table header | CONFIRMED | `proto:routes/$workspace/p/$key/epics/index.tsx:251` `EpicsToolbar` (`proto:features/epics/EpicList.tsx:73-166`: state tabs, lead filter, display options); `EpicList.tsx:328` `EpicColumnsHeader` (`parts.tsx:105-154`, sortable Name, Target date, Progress) | `projects.$key.$section.tsx:54-75` no toolbar; `EpicList.tsx:100-116` rows with no header |
| 4 | Issues: no filter | CONFIRMED | `issues.tsx:149` `FilterMenu`, `:193` `FilterChips` (`proto:containers/FilterMenu.tsx:183-325`); params `proto:containers/view-search.ts:33-37,119-131` | `ui/src/features/issues/view-search.ts:11-17` has no filter fields; only `DisplayOptions.tsx` (layout, grouping, ordering, completed) |
| 5 | Issue row lacks the delegate avatar | CONFIRMED | `proto:components/app/list.tsx:517-519` (narrow) and `:540-548` (delegate overlaps assignee, `-space-x-1`); board card `proto:components/app/board.tsx:113-117` | `ui/src/features/issues/IssueRow.tsx:60-76` has no `delegate` prop; `:97,128,137-145` assignee only; `IssueCard.tsx:50` same. Data is there: `src/actions/issues.rs:73,95` → `issues-data.ts:26` `delegate_id`. Also `issue-people.ts:9` never sets `agent`, so an agent avatar would draw as a human circle (`packages/kit/src/components/app/people.tsx` `agentRadius`) |
| 6 | Pages screens have the same problems | PARTLY | Header `proto:features/pages/PagesHome.tsx:60-79` (`ProjectHeader`, ghost "New page"); column header `proto:features/pages/PageList.tsx:260-275`; row `PageListRow.tsx:149-181`; tabs `PagesHome.tsx:17-21,82` | Header CONFIRMED: `ui/src/features/pages/HomeHeader.tsx:16-27` plain string "Wiki / Pages", filled button. Column header CONFIRMED: `PageList.tsx:152-176` has none. Filters: search + Filters popover (`PageList.tsx:104-113`, `PageFilters.tsx`) already follow `list-filters`; tabs are missing (`PagesHome.tsx:17-21,82`). Row columns Subpages, Epic, Editor are NOT portable: pages are flat, no `updated_by`, summaries carry no epics (`docs/plans/pages.md:128,131`). The index route is a document by design (`pages.md:521`) |

Screenshots (ours, Storybook at 1280×800, light): `/tmp/claude-1000/s/989514860447/scratchpad/parity/`
`ours-pages-issues-project-issues--default-1280.png`, `ours-pages-epics-epics--default-1280.png`,
`ours-pages-pages-all-pages--default-1280.png`, `ours-pages-pages-wiki-index--default-1280.png`,
`ours-blocks-issues-issue-row--row-1280.png`. Prototype screenshots: not taken. The prototype has no
`node_modules`, no running Storybook, and installing its packages was refused in this session.


### Gap list

- G1 Header title is a string; prototype is a `Breadcrumb` with the project mark, linked (`header.tsx:19-20`, `header-parts.tsx:13-25`).
- G2 "New …" is a filled button; prototype is a ghost button whose text hides below `@md/panel` (`issues.tsx:121-131`, `proto:components/app/responsive.tsx:419-421`).
- G3 No toolbar row under the header; prototype `Toolbar` (`proto:components/app/chrome.tsx:384-400`) in the `PanelLayout` `toolbar` slot (`proto:layouts/PanelLayout.tsx:15,31`). Ours `ui/src/layouts/PanelLayout.tsx:4` has no slot.
- G4 Issues: no filters. Issues get the popover filters, the same as the other list pages, via `list-filters` (one select per filter, as `PageFilters.tsx` and `features/settings/memories/MemoryFilters.tsx`).
- G5 Issues: layout is a select in Display options (`DisplayOptions.tsx:87-100`); prototype is a List/Board icon toggle in the toolbar (`issues.tsx:150-177`).
- G6 Issues: filtered-empty state with "Clear filters" missing (`issues.tsx:83-111`).
- G7 Issue row and card: no delegate avatar; agents not marked as agents (audit row 5).
- G8 Epics: no filters (state, lead) (`EpicList.tsx:73-116`).
- G9 Epics: no column header, no sort by header (`parts.tsx:105-154`).
- G10 Epic row: bar instead of ring and percent; no issue count; status is icon + text instead of a `Pill` (`parts.tsx:235-291`).
- G11 Kit has no `Toolbar`, `CollapsibleLabel`, `ListHeader` (`proto:components/app/list.tsx:395-405`), tabs (`proto:components/app/chrome.tsx:138-218`, `responsive.tsx:330-387`) or public `ProgressRing` (a private copy sits in `packages/kit/src/components/app/collapsible-section.tsx:75-92`). The filter popover shell and its `OptionRow` are hand-built in `DisplayOptions.tsx:77-86,166-175` and `PageFilters.tsx:14-36`.
- G12 Pages: header string (G1, G2), no column header (`PageList.tsx:260-275`); search and Filters sit in the list body, not in the toolbar slot.
- G13 No view tabs on Issues (`issues.tsx:62-67,139-144`), Epics (`EpicList.tsx:76-96`, `search.ts:14-19`) or Pages (`PagesHome.tsx:17-21,82`).

## 2. Current state and what this adds

Today every list page builds its header inline from kit `ViewHeader` with a string title
(`projects.$key.$section.tsx:36,58`, `HomeHeader.tsx:16`). The project crumb is written twice already
(`features/issues/IssueHeader.tsx:39-48`, `features/epics/EpicPage.tsx:96-107`). This plan adds one
`ProjectHeader`, a `toolbar` slot on `PanelLayout`, kit `Toolbar`, `CollapsibleLabel`, `ListHeader`,
`ProgressRing`, `ResponsiveTabs`, `OptionsPopover` and `OptionRow`; popover filters and tabs on Issues,
Epics and Pages, both on URL params; the epic column header; the ring with percent and issue count; the
delegate avatar. No server change.

## 3. Dependencies

Local (measured by reading the tree today):
- Kit `ViewHeader`, `Breadcrumb` `packages/kit/src/components/app/chrome.tsx:23-114`; `InitialMark` `initial-mark.tsx:25`; `ListRow`, `List` `list.tsx`; `RowColumn` `responsive.tsx:30`; `Pill` `pills.tsx:30`; `Person` `people.tsx:85`; `inputClass` `settings/controls.tsx`; `Popover`, `Switch`, `Button` (`size` `icon`, `icon-sm`), `DropdownMenu` in `components/ui`.
- Projects: `useWorkspaceProjects` `ui/src/features/projects/projects-data.ts`, `ProjectData.hue` (`:12`).
- Issues: `StatusCategory` `issues-data.ts:14` (no `triage`); `UNASSIGNED` in `issue-groups.ts` (used at `IssueBoard.tsx:67`); `PRIORITY_LABELS` `issue-icons.tsx:78`; `useProjectIssues` (statuses), `useWorkspacePeople`, `useWorkspaceLabels` (`labels-data.ts:53`) as used in `ProjectIssues.tsx:26-39`.
- Epics: `EpicData` `features/issues/epics-data.ts:15-29` (`counted_issues` excludes canceled and duplicate, `src/actions/epics.rs:96`); `EPIC_STATE_LABEL`, `EpicStateIcon` `features/issues/epic-icons.tsx:5-24`.
- Pages: `PageSummaryData.author_id` `pages-data.ts:20`; signed-in user from `meQuery` `ui/src/auth/queries.ts:24`.
- Route tree: flat files under `ui/src/routes/$workspace/`; a static segment (`projects.$key.epics.index.tsx`) wins over `$section` for `/projects/MOB/epics` (assumed from TanStack Router ranking; checked by the epics page stories in T0).

Remote: none. No new package.

## 4. Architecture

Review: not reviewed yet. The lead reviews before wave 1; record who and what changed here.

```
routes/…/projects.$key.$section.tsx (issues)              routes/…/projects.$key.epics.index.tsx
  PanelLayout                                               PanelLayout
    header  = ProjectHeader crumbs=[Issues]                   header  = ProjectHeader crumbs=[Epics]
              actions = ghost "New issue" + CollapsibleLabel            actions = ghost "New epic"
    toolbar = IssueToolbar = kit Toolbar                      toolbar = EpicsToolbar = kit Toolbar
              left : ResponsiveTabs (tab)                               left : ResponsiveTabs (state)
              right: IssueFilters, layout toggle, DisplayOptions        right: EpicFilters
    body    = ProjectIssues (filterIssues before list/board)  body    = ProjectEpics → EpicList
                                                                        EpicColumnsHeader (kit ListHeader)
                                                                        EpicRow (Pill, count, ring, %)
features/pages (after P.9): HomeHeader → ProjectHeader; HomePages toolbar = tabs (author) left,
SearchField + PageFilters right; PageList gets a ListHeader
```

### Tabs are presets of the URL filter params

A list's tabs are the values of one of its popover filters. Each list declares one `…_TAB_ITEMS`
array; the `ResponsiveTabs` in the toolbar and that filter's `<select>` in the popover both render
from it, both read `search.<param> ?? "all"`, and both write `onSearchChange({ ...search, <param>:
value === "all" ? undefined : value })`. The tab strip holds no state; the selected tab is derived
from the URL. So a tab and the popover cannot disagree, and "Clear filters" (which drops the param)
returns to the "All …" tab. Other filters (assignee, lead, …) combine with the tab and are left alone
when the tab changes. No tab shows a count.

| List | Prototype tabs | Denrei tabs (param) | Why it differs |
|---|---|---|---|
| Issues | Triage, Active, Backlog, All issues (`issues.tsx:62-67`; categories `proto:containers/view-search.ts:80-83`) | Active, Backlog, All issues (`tab`: `active` = unstarted + started, `backlog` = backlog) | Triage struck: Denrei has no `triage` category (`issues-data.ts:14`) |
| Epics | All epics, Active, Planned, Completed (`proto:features/epics/search.ts:14-19`) | All epics, In progress, Planned, Done (`state`) | Denrei's epic states are `planned`, `in_progress`, `done` with these labels (`epic-icons.tsx:7-11`, GLOSSARY "Epic state"); no `paused` |
| Pages | All, Created by me, In epics (`PagesHome.tsx:17-21`) | All, Created by me (`author`: `me`) | In epics struck: page summaries carry no epics (`pages.md:128,131`) |

### Types (copy as written)

```ts
// packages/kit/src/components/app/chrome.tsx  (port proto:components/app/chrome.tsx:384-400)
export type ToolbarProps = { left?: ReactNode; right?: ReactNode }
export const Toolbar   // h-toolbar row, px-4, right cluster ml-auto

// packages/kit/src/components/app/responsive.tsx
// CollapsibleLabel: port proto:components/app/responsive.tsx:419-421
export type CollapsibleLabelProps = { children: ReactNode }
export function CollapsibleLabel(props: CollapsibleLabelProps)   // @max-md/panel:sr-only
// ResponsiveTabs: port proto:components/app/responsive.tsx:330-387 with TabPills proto:components/app/chrome.tsx:138-218
// as a private function in the same file; no count (AGENTS.md: no counters on tabs)
export type TabItem<T extends string> = { value: T; label: string }
export type ResponsiveTabsProps<T extends string> = {
    items: readonly TabItem<T>[]
    value: T
    onChange: (value: T) => void
    "aria-label": string
}
export function ResponsiveTabs<T extends string>(props: ResponsiveTabsProps<T>)  // tablist from @3xl/panel, menu button below

// packages/kit/src/components/app/list.tsx  (port proto:components/app/list.tsx:395-405)
export type ListHeaderProps = ComponentProps<"div">
export function ListHeader(props: ListHeaderProps)   // h-band, text-meta tertiary, hidden @max-md/panel

// packages/kit/src/components/app/progress-ring.tsx  (port proto:components/app/icons.tsx:207-240; replaces collapsible-section.tsx:75-92)
export type ProgressRingProps = { value: number; max: number; label: string; className?: string }
export const ProgressRing   // max 0 draws the empty track; value >= max > 0 strokes var(--success), else brand

// packages/kit/src/components/app/options-popover.tsx  (recompose DisplayOptions.tsx:77-86,166-175 and PageFilters.tsx:14-36)
export type OptionsPopoverProps = { label: string; icon: ReactNode; children: ReactNode }
export const OptionsPopover  // ghost icon Button aria-label={label} + PopoverContent align="end" w-[300px] gap-3 p-3
export type OptionRowProps = { label: string; children: ReactNode }
export function OptionRow(props: OptionRowProps)    // h-prop row, label left, control right

// ui/src/layouts/PanelLayout.tsx  (port proto:layouts/PanelLayout.tsx:15,31)
type PanelLayoutProps = { header: ReactNode; toolbar?: ReactNode; children: ReactNode }

// ui/src/features/projects/ProjectHeader.tsx  (port proto:routes/-shared/header.tsx:6-28 + proto:containers/header-parts.tsx:13-25)
export type ProjectHeaderProps = {
    workspace: string
    projectKey?: string               // undefined: the workspace Wiki
    crumbs: readonly BreadcrumbItem[]
    actions?: ReactNode
}
// root crumb: project → { id: key, label: project?.name ?? key, icon: <InitialMark name hue />, render: Link to section "issues" }
//             wiki    → { id: "wiki", label: "Wiki", icon: <BookOpen />, render: Link to "/$workspace/wiki" }

// ui/src/features/issues/view-search.ts
export const ISSUE_TABS = ["active", "backlog"] as const
export type IssueTab = (typeof ISSUE_TABS)[number]
export const ISSUE_TAB_ITEMS: readonly TabItem<IssueTab | "all">[] = [
    { value: "active", label: "Active" },
    { value: "backlog", label: "Backlog" },
    { value: "all", label: "All issues" },
]
export const ISSUE_TAB_CATEGORIES: Record<IssueTab, readonly StatusCategory[]> = {
    active: ["unstarted", "started"],
    backlog: ["backlog"],
}
export type IssueViewSearch = {
    layout?: IssueLayout
    groupBy?: GroupBy
    orderBy?: OrderBy
    completed?: false
    hide?: DisplayProperty[]
    tab?: IssueTab
    assignee?: string      // user_id, or UNASSIGNED
    priority?: number      // 0..4
    label?: string         // label_id
}
export function hasIssueFilters(search: IssueViewSearch): boolean        // tab, assignee, priority or label set
export function clearIssueFilters(search: IssueViewSearch): IssueViewSearch
export function filterIssues(
    issues: readonly IssueData[],
    statuses: readonly StatusData[],
    search: IssueViewSearch,
): readonly IssueData[]

// ui/src/features/epics/epics-search.ts  (port proto:features/epics/search.ts:1-31)
export const EPIC_ORDERS = ["target", "name", "progress"] as const
export type EpicOrder = (typeof EPIC_ORDERS)[number]
export const NO_LEAD = "none"
export const EPIC_TAB_ITEMS: readonly TabItem<EpicState | "all">[] = [
    { value: "all", label: "All epics" },
    { value: "in_progress", label: EPIC_STATE_LABEL.in_progress },
    { value: "planned", label: EPIC_STATE_LABEL.planned },
    { value: "done", label: EPIC_STATE_LABEL.done },
]
export type EpicsSearch = {
    state?: EpicState
    lead?: string                          // user_id, or NO_LEAD
    orderBy?: Exclude<EpicOrder, "target">
}
export function parseEpicsSearch(search: Record<string, unknown>): EpicsSearch
export function hasEpicFilters(search: EpicsSearch): boolean    // state or lead set
export function visibleEpics(epics: readonly EpicData[], search: EpicsSearch): readonly EpicData[]
// filter, then sort: target date ascending with none last, name, or completed/counted descending (proto:features/epics/EpicList.tsx:172-179)

// ui/src/features/pages/pages-search.ts
export const PAGE_TAB_ITEMS: readonly TabItem<"me" | "all">[] = [
    { value: "all", label: "All" },
    { value: "me", label: "Created by me" },
]
export type PagesSearch = { trashed?: true; author?: "me" }

// ui/src/features/issues/IssueRow.tsx, IssueCard.tsx
IssueRowProps.delegate?: PersonData
IssueCardProps.delegate?: PersonData
```

### How the pieces connect

- The route reads `Route.useSearch()` and passes `search` and `onSearchChange = (next) => navigate({ search: next, replace: true })` to the toolbar block and the body block.
- `IssueToolbar` renders kit `Toolbar`: left `ResponsiveTabs items={ISSUE_TAB_ITEMS}` on `search.tab`; right `IssueFilters`, the layout toggle, `DisplayOptions`. `IssueFilters` is an `OptionsPopover` (label "Filters", `ListFilter`) with four `OptionRow` selects, each with "All" first: Status (from `ISSUE_TAB_ITEMS`, on `tab`), Assignee (No assignee = `UNASSIGNED`, then people from `useWorkspacePeople`), Priority (`PRIORITY_LABELS`, value as number), Label (`useWorkspaceLabels`). Statuses for `filterIssues` come from `useProjectIssues`.
- `ProjectIssues` calls `filterIssues(projectIssues, statuses, search)` in its `useMemo` (`ProjectIssues.tsx:33-36`) before the epic narrowing, so list and board get the same rows. The route's `empty` shows "No issues match" with "Clear filters" (`clearIssueFilters`) when `hasIssueFilters(search)`.
- `EpicsToolbar` renders `Toolbar`: left `ResponsiveTabs items={EPIC_TAB_ITEMS}` on `search.state`; right `EpicFilters` (`OptionsPopover` with Status from `EPIC_TAB_ITEMS` and Lead: No lead = `NO_LEAD`, then people). `EpicList` calls `visibleEpics(epics, search)`; `EpicColumnsHeader.onOrder` writes `orderBy`.
- `EpicRow` reads `counted_issues` (plain text in the Issues column) and `completed_issues` for `ProgressRing` and the percent `Math.round(completed / counted * 100)`, `0` when counted is 0.
- `IssueList` and `IssueBoard` look up `issue.delegate_id` in the same `peopleById` map as the assignee and pass `delegate`.
- `HomePages` renders `Toolbar`: left `ResponsiveTabs items={PAGE_TAB_ITEMS}` on `search.author`; right `SearchField` and `PageFilters` (Trashed switch plus a "Created by" select from `PAGE_TAB_ITEMS`). It keeps the search text and drops pages whose `author_id` is not the signed-in `user_id` when `author === "me"`, then passes `pages` and `query` to `PageList`.

## 5. Mockup

```
[≡] (M) Mobile app › Issues                                        [+ New issue]
 (Active) Backlog  All issues                       [⏷ Filters] [☰|▥] [⚙ Display]
───────────────────────────────────────────────────────────────────────────────
▾ Todo
  ▮ MOB-11  ○  Add CSV export to the invoices table              [🤖][A]   Feb 2

[≡] (M) Mobile app › Epics                                          [+ New epic]
 (All epics) In progress  Planned  Done                                [⏷ Filters]
    Name ↓                      Status          Lead         Target date  Issues  Progress
  ● Offline sync                (◐ In progress)  (S) Sample   Dec 5        8       ◔ 38%
```

Visual reference: the prototype stories `Pages/Issues`, `Pages/Epics` (`proto:features/epics/EpicList.page.stories.tsx`), `Pages/Pages home` (`proto:features/pages/PagesHome.page.stories.tsx`).

## 6. Flows

1. **Tab.** Press "Active" → `tab=active` (replace) → `filterIssues` keeps unstarted and started statuses → the popover's Status select reads "Active". Choosing "All issues" in either place drops `tab`.
2. **Popover filter.** Filters → Assignee = Ada → `assignee=<id>`; the tab stays; rows narrow; "Clear filters" in the empty state drops `tab`, `assignee`, `priority`, `label`.
3. **Epics.** Tab "Done" → `state=done`; Filters → Lead = No lead → `lead=none`; header "Progress" → `orderBy=progress`; "Target date" drops it.
4. **Pages.** Tab "Created by me" → `author=me` → only the signed-in user's pages; Trashed still combines.
5. **Delegate.** An issue with `delegate_id` shows the agent avatar (rounded square) left of the assignee in the row's assignee cell, in the narrow second line and on the board card.
6. **Header.** Every list page shows `Project › Section` (or `Wiki › Pages`); the project crumb links to Issues; "New …" loses its text below `@md/panel` but keeps its name.

## 7. Acceptance criteria

```
AC-1  As a member, I want the same header on every list page, so that I always know where I am.
      GIVEN Issues, Epics, Pages index or All pages WHEN it renders THEN the header is ProjectHeader:
      a breadcrumb starting with the project mark and name (or Wiki), linked, and a ghost "New …" action.
      Verify by: page stories pages-issues-project-issues--default, pages-epics-epics--default,
      pages-pages-all-pages--default, pages-pages-wiki-index--default (play: getByRole("navigation", {name: "Breadcrumb"})).
AC-2  As a member on a phone, I want the header to fit.
      GIVEN a 375 px panel WHEN Issues renders THEN "New issue" shows its icon only and keeps the name "New issue",
      and the tabs collapse to one menu button. Verify by: pages-issues-project-issues--mobile play + screenshot.
AC-3  As a member, I want the most important filter as tabs, so that I switch views in one click.
      GIVEN Issues WHEN I press the "Active" tab THEN only unstarted and started issues show, the URL holds
      tab=active, and the Filters popover's Status select reads "Active". Verify by: story
      pages-issues-project-issues--active-tab; view-search.test.ts filterIssues cases.
AC-4  As a member, I want tabs and filters never to disagree.
      GIVEN the "Backlog" tab WHEN I set Status to "All issues" in the popover THEN the "All issues" tab is selected
      and tab leaves the URL. Verify by: story pages-issues-project-issues--popover-moves-the-tab.
AC-5  As a member, I want to filter issues by assignee, priority and label.
      GIVEN issues of Ada and Grace WHEN I pick Assignee = Ada THEN only Ada's rows show and the URL holds assignee.
      Verify by: story pages-issues-project-issues--filtered-by-assignee; IssueFilters stories.
AC-6  As a member, I want to clear filters when nothing matches.
      GIVEN filters that match no issue WHEN the list renders THEN "No issues match" shows with "Clear filters",
      which drops tab, assignee, priority and label. Verify by: story pages-issues-project-issues--no-match-clears-filters.
AC-7  (error) GIVEN a URL with tab=triage, priority=9 WHEN it parses THEN both drop and the page renders all issues;
      an unknown assignee id matches nothing. Verify by: view-search.test.ts.
AC-8  As a member, I want to switch list and board from the toolbar.
      GIVEN the list WHEN I press the Board toggle THEN layout=board and the board renders; Display options no longer
      has a Layout row. Verify by: story pages-issues-project-issues--board-from-the-toggle; DisplayOptions stories.
AC-9  As a member, I want to see which agent an issue is delegated to.
      GIVEN an issue with delegate_id of an agent WHEN the row and card render THEN the agent avatar (agent shape,
      name "<name> · agent") shows beside the assignee. Verify by: blocks-issues-issue-row--delegated,
      --delegated-narrow, issue card story --delegated.
AC-10 As a lead, I want epic tabs and filters.
      GIVEN three epics WHEN I press the "Done" tab THEN only done epics show, the URL holds state=done and the
      popover Status reads "Done"; Lead = No lead keeps epics without a lead. Verify by: stories
      pages-epics-epics--done-tab, --no-lead; epics-search.test.ts.
AC-11 As a lead, I want a column header that sorts.
      GIVEN the epics list WHEN I press "Progress" THEN rows sort by completed/counted descending, name second,
      and the URL holds orderBy=progress. Verify by: story pages-epics-epics--sorted-by-progress; epics-search.test.ts.
AC-12 As a lead, I want each epic row to show its progress ring, percent and issue count.
      GIVEN an epic with 3 of 8 counted issues completed WHEN the row renders THEN a ring at 38 %, the text "38%"
      and "8" in the Issues column show; the ring is named "Progress of <title>: 3 of 8 issues completed".
      Verify by: blocks-epics-epic-row--in-progress (play: getByRole("img", {name: /3 of 8/})).
AC-13 (edge) GIVEN an epic whose issues are all canceled WHEN the row renders THEN the ring is an empty track,
      "0%" and "0" show, and nothing reads NaN. Verify by: blocks-epics-epic-row--all-canceled.
AC-14 (error) GIVEN the epics request fails WHEN the page renders THEN the header, tabs and Filters stay and the
      list shows the existing retry state. Verify by: pages-epics-epics--load-error.
AC-15 As a member, I want pages tabs, a column header and the search in the toolbar.
      GIVEN All pages WHEN I press "Created by me" THEN only my pages show, the URL holds author=me and the
      popover "Created by" reads "Created by me"; "Name" and "Updated" head the rows. Verify by:
      pages-pages-all-pages--default, --created-by-me; blocks-pages-pagelist--default.
```

## 8. Tasks

Every task: port from the cited prototype lines (port, never paste: tokens, no `any`, no comments,
props typed `<Name>Props`); stories per `write-stories`; screenshots at 375 and 1280, light and dark,
looked at; `just ui-typecheck`, `just ui-lint`, `just ui-test`. Stage changed tests and stories.
Line counts are estimates including stories.

**Wave 1 (parallel, disjoint files)**

- **T1 Kit chrome pieces** (sonnet). Files: `packages/kit/src/components/app/chrome.tsx` (+`Toolbar`), `list.tsx` (+`ListHeader`), new `progress-ring.tsx`, `collapsible-section.tsx` (use `ProgressRing`, delete the private copy at `:75-92`, pass `label={`${value} of ${max}`}`); stories `chrome.stories.tsx`, `list.stories.tsx`, new `progress-ring.stories.tsx` (0, partial, full, max 0, dark). Source: §4 Types; `proto:components/app/chrome.tsx:384-400`, `list.tsx:395-405`, `icons.tsx:207-240`. AC-13 (ring). ~170 lines.
- **T2 Kit tabs and options popover** (sonnet). Files: `packages/kit/src/components/app/responsive.tsx` (+`CollapsibleLabel`, +`ResponsiveTabs` with private `TabPills`), new `options-popover.tsx` (`OptionsPopover`, `OptionRow`); stories `responsive.stories.tsx` (tabs wide, narrow menu, keyboard arrows and Home/End play, long labels, dark; collapsible label wide and narrow), new `options-popover.stories.tsx` (closed, open with a select row and a switch row, dark, mobile). Source: §4 Types; `proto:components/app/chrome.tsx:138-218`, `responsive.tsx:330-387,419-421`; `DisplayOptions.tsx:77-86,166-175`. AC-2, AC-3 (tabs). ~260 lines.
- **T3 Header and layout slot** (sonnet). Files: `ui/src/layouts/PanelLayout.tsx` (+`toolbar`), `ui/src/layouts/AppShell.stories.tsx` (one story with a toolbar row); new `ui/src/features/projects/ProjectHeader.tsx` + `ProjectHeader.stories.tsx` (project, project loading shows the key, wiki, long name, dark, mobile); `features/projects/index.ts` export. Source: §4 Types; `proto:routes/-shared/header.tsx:6-28`, `proto:containers/header-parts.tsx:13-25`, `proto:layouts/PanelLayout.tsx:15,31`. AC-1 (block). ~120 lines.
- **T4 Delegate avatar** (sonnet). Files: `ui/src/features/issues/issue-people.ts` (`agent: member.kind === "agent"` on each person), `IssueRow.tsx` (+`delegate` at the assignee cell and the narrow line, `-space-x-1`), `IssueCard.tsx` (+`delegate`), `IssueList.tsx` and `IssueBoard.tsx` (pass `delegate` from `peopleById.get(issue.delegate_id)`); stories `IssueRow.stories.tsx` (`Delegated`, `DelegatedNarrow`, `DelegatedDark`), `IssueCard.stories.tsx` (`Delegated`), sample data with one `delegate_id`. Source: `proto:components/app/list.tsx:517-519,540-548`, `board.tsx:113-117`. AC-9. ~70 lines.
- **T0 Epics route split** (haiku, pure move). Files: new `ui/src/routes/$workspace/projects.$key.epics.index.tsx` holding the epics branch of `projects.$key.$section.tsx:54-75` and its loading and not-found guards; delete that branch and `|| section.id === "epics"` at `:80` from the section route; `ProjectEpics.page.stories.tsx` mounts the new path. No behavior change. Source: §3 route tree. Verify: every `pages-epics-epics--*` story passes. ~60 lines.
- **T7 Skill and docs** (haiku). Files: `.apm/skills/list-filters/SKILL.md` (section 9), then `just install-skills`; `docs/spec/issues-and-epics.md:24` and `docs/plans/epics.md:27` → "Progress: completed issues of the counted issues (canceled and duplicate excluded). The epic page shows a bar; an epics list row shows a ring, the percent and the counted issue count as plain text."; `FEATURES.md` line "🚧 List parity: shared project header, tabs and filters on issues, epics and pages, epic progress ring, delegate avatar (plan `docs/plans/list-parity.md`)". ~15 lines.

**Wave 2 (after T1, T2, T3; T5a and T6a in parallel)**

- **T5a Issue filters** (sonnet). Files: `ui/src/features/issues/view-search.ts` (§4 Issues block, parse whitelists every value) + `view-search.test.ts` (parse, `filterIssues` per tab and per filter, `clearIssueFilters`), new `IssueFilters.tsx` + `IssueFilters.stories.tsx` (closed, open, each filter applied, dark, mobile), `DisplayOptions.tsx` (use `OptionsPopover`/`OptionRow`, drop the Layout row and its local `OptionRow`) + `DisplayOptions.stories.tsx`. Source: §4 "Tabs are presets"; `proto:containers/view-search.ts:62-116`. AC-5, AC-7, AC-8 (popover part). ~250 lines.
- **T6a Epic list pieces** (sonnet). Files: new `ui/src/features/epics/epics-search.ts` + `epics-search.test.ts`, new `EpicFilters.tsx` + stories, new `EpicColumnsHeader.tsx` + stories (port `parts.tsx:105-154`, kit `ListHeader`, `col` widths exported for the row), `EpicRow.tsx` (status `Pill` with `EpicStateIcon`, Issues column `counted_issues`, `ProgressRing` + percent per `parts.tsx:235-291`; keep `HueDot`), `EpicList.tsx` (`visibleEpics`, header, filtered-empty with "Clear filters"), `ProjectEpics.tsx` (pass `search`, `onSearchChange`), `index.ts`; stories `EpicRow.stories.tsx`, `EpicList.stories.tsx`. `EpicProgress.tsx` stays for `EpicMain.tsx:56`. Source: `proto:features/epics/search.ts:1-31`, `EpicList.tsx:172-179,303-328`, `parts.tsx:105-154,235-291`. AC-11, AC-12, AC-13. ~300 lines.

**Wave 3 (T5b after T5a, T6b after T6a and T0; in parallel)**

- **T5b Issues page** (sonnet). Files: `ui/src/routes/$workspace/projects.$key.$section.tsx` (issues branch: `ProjectHeader`, ghost "New issue" with `CollapsibleLabel`, `toolbar={<IssueToolbar …/>}`, `empty` with Clear filters, `navigate(…, replace: true)`; other sections use `ProjectHeader` with `crumbs=[{ label: section.label }]`; the title string goes), new `IssueToolbar.tsx` + stories (layout toggle: two `Button variant="ghost" size="icon-sm"` with `aria-pressed`, `Rows3`/`Columns3`, in a bordered group per `issues.tsx:150-177`), `ProjectIssues.tsx` (`filterIssues`), `index.ts` exports, `ProjectIssues.page.stories.tsx` (AC-1..8 stories). Source: `issues.tsx:83-196`. AC-1..4, AC-6, AC-8. ~230 lines.
- **T6b Epics page** (sonnet). Files: `ui/src/routes/$workspace/projects.$key.epics.index.tsx` (`ProjectHeader`, ghost "New epic", `toolbar={<EpicsToolbar …/>}`, `validateSearch: parseEpicsSearch`), new `EpicsToolbar.tsx` + stories, `features/epics/index.ts` export, `ProjectEpics.page.stories.tsx` (AC-1, AC-10, AC-11, AC-14). Source: `proto:routes/$workspace/p/$key/epics/index.tsx:225-269`, `EpicList.tsx:73-98`. ~170 lines.

**Wave 4 (after T5b and after P.9 lands)**

- **T8 Pages** (sonnet). Files: `ui/src/features/pages/pages-search.ts` (+`author`, `PAGE_TAB_ITEMS`) + `pages-search.test.ts`, `PageFilters.tsx` (use `OptionsPopover`/`OptionRow`; + "Created by" select), `HomeHeader.tsx` (→ `ProjectHeader` with `crumbs=[{ label: "Pages" }]`, ghost "All pages", ghost "New page" with `CollapsibleLabel`), `HomePages.tsx` (crumbs `Pages` linked to the index, then `All pages`; `toolbar` per §4; search text state and the author filter move here), `PageList.tsx` (takes `query`; drops its search row; `ListHeader` "Name" / "Updated"), `PageRow.tsx` (Updated width shared with the header); stories `HomeHeader.stories.tsx`, `PageFilters.stories.tsx`, `PageList.stories.tsx`, all-pages and wiki-index page stories. Source: `PagesHome.tsx:17-21,58-84`, `PageList.tsx:260-275`. AC-1, AC-15. ~240 lines.

Then: `just fmt`, `just verify`, `just deploy-dev`, live check of Issues, Epics, All pages at 375 and 1280.

## 9. Skill edit (T7)

File `.apm/skills/list-filters/SKILL.md` (source of `.claude/skills/list-filters/SKILL.md`, synced by `just install-skills`).

- Description ends: `…pinned or similar, or a list page header, toolbar or tabs.`
- Intro line becomes: "Filters on a list page are one icon button that opens a popover, plus a search field, and at most five tabs for its most important filter. Copy the Issues pattern; never invent a row of toggles."
- New section before "Pieces":

  > ## Header, toolbar and tabs
  >
  > Every list page renders `ProjectHeader` (`ui/src/features/projects/ProjectHeader.tsx`) as its `PanelLayout` header, with a ghost "New …" button whose text sits in `CollapsibleLabel`, and puts its view controls (tabs left; search, Filters, layout, Display options right) in the kit `Toolbar` in the `PanelLayout` `toolbar` slot; never a `ViewHeader` with a string title.
  >
  > A list may show its most important filter as tabs: kit `ResponsiveTabs`, at most five, the first "All …". A tab is a preset of a URL filter param: the tabs and that filter's select in the popover render from one `<NAME>_TAB_ITEMS` array, both read `search.<param> ?? "all"` and both write the param (omitted for "all"), so the selected tab is derived from the URL and the two never disagree. Tabs show no counts.

- "Filters button" bullet: "`OptionsPopover` (`packages/kit/src/components/app/options-popover.tsx`) with `label="Filters"` and a `ListFilter` icon, as in `ui/src/features/issues/IssueFilters.tsx`."
- "Rows inside the popover" bullet: "`OptionRow`, label left, control right" replaces "a `h-prop` row".
- "Never" list: "No custom tab strips, pill rows or checkbox rows to filter; use the popover." becomes "No tab that is not a value of a popover filter, no pill rows or checkbox rows to filter." and "No counters or badges on the button, options or groups" becomes "…on the button, tabs, options or groups".

## 10. Struck

- ~~Prototype `FilterMenu` and `FilterChips`~~ (`proto:containers/FilterMenu.tsx:183-325`): user 2026-12-09, keep the `list-filters` popover with one select per filter.
- ~~Multi-value filters~~ (`proto:containers/view-search.ts:33-37` arrays): one select per filter holds one value.
- ~~Triage tab~~ (`issues.tsx:63`): no `triage` status category in Denrei.
- ~~In epics tab~~ (`PagesHome.tsx:20`): page summaries carry no epics; needs an API change.
- ~~Tab counts~~ (`issues.tsx:63`, `EpicList.tsx:81`): AGENTS.md, no counters.
- ~~Notifications bell in the header~~ (`header.tsx:23`): Denrei has no input-needed feed yet; it joins `ProjectHeader` with that feature.
- ~~`HeaderActions` with the "…" fold~~ (`responsive.tsx:424-470`): no list page has secondary actions; port it with the first one.
- ~~Deployed filter~~ (`FilterMenu.tsx:35,81-118`): Denrei has no environments.
- ~~"<agent> working" pill~~ (`list.tsx:162-166`): needs per-issue run state the list does not load; bead.
- ~~Epic grouping bands and Display options~~ (`EpicList.tsx:117-161,181-222`): not in the report; the header sort covers ordering.
- ~~Inline pickers on epic rows~~ (`EpicList.tsx:465-507`), ~~`EpicMark`~~ (`parts.tsx:99-101`): Denrei marks epics with `HueDot` everywhere (`IssueProperties.tsx:148`).
- ~~Pages Subpages, Epic, Editor columns, add-subpage and row menu~~ (`PageListRow.tsx:149-181`): user 2026-12-09, Pages get only the header, table header and tabs; pages are flat, no `updated_by`, summaries have no epics (`pages.md:128,131`).
- ~~Go to page in the pages header~~ (`PagesHome.tsx:67-72`): planned as L.5 in `docs/plans/pages.md`.
- ~~`ProjectHeader` on the issue and epic pages~~ (`IssueHeader.tsx:39-48`, `EpicPage.tsx:96-107`): outside list pages; bead.
- ~~`OptionsPopover` in `MemoryFilters.tsx`~~: not touched by this plan; bead.
- ~~A total issue count from the server~~: `counted_issues` is the count, as the user chose.

## 11. Open questions

- ~~OQ-1 Filters~~: user 2026-12-09, keep the `list-filters` popover (one select per filter); no `FilterMenu`.
- ~~OQ-2 Tabs~~: user 2026-12-09, port the tabs on Issues, Epics and Pages, at most five per list, as presets of URL filter params (§4); the skill is relaxed (§9).
- ~~OQ-3 Epic row~~: user 2026-12-09, ring + percent + issue count as plain text, canceled and duplicate excluded as the server returns.

## 12. Self-check

- Every type in §4 has a user in §8: `Toolbar` (T5b, T6b, T8), `CollapsibleLabel` (T5b, T6b, T8), `ResponsiveTabs`/`TabItem` (T5b, T6b, T8 and the three `…_TAB_ITEMS`), `ListHeader` (T6a, T8), `ProgressRing` (T1 collapsible-section, T6a), `OptionsPopover`/`OptionRow` (T5a IssueFilters and DisplayOptions, T6a EpicFilters, T8 PageFilters), `PanelLayoutProps.toolbar` (T5b, T6b, T8), `ProjectHeader` (T5b, T6b, T8), `ISSUE_TABS`, `ISSUE_TAB_ITEMS`, `ISSUE_TAB_CATEGORIES`, `IssueViewSearch` fields, `hasIssueFilters`, `clearIssueFilters`, `filterIssues` (T5a, T5b), `EPIC_ORDERS`, `NO_LEAD`, `EPIC_TAB_ITEMS`, `EpicsSearch`, `parseEpicsSearch`, `hasEpicFilters`, `visibleEpics` (T6a, T6b), `PAGE_TAB_ITEMS`, `PagesSearch.author` (T8), `delegate` (T4).
- Every field in the code blocks is used in the prose: `tab`, `assignee`, `priority`, `label` (flows 1-2, AC-3..7); `state`, `lead`, `orderBy` (flow 3, AC-10..11); `author` (flow 4, AC-15); `trashed` (flow 4, kept).
- Gaps to tasks: G1-G3 T1, T2, T3, T5b, T6b, T8; G4 T5a; G5 T5a, T5b; G6 T5b; G7 T4; G8 T6a, T6b; G9 T1, T6a; G10 T1, T6a; G11 T1, T2; G12 T8; G13 T2, T5a, T5b, T6a, T6b, T8.
- AC to tasks: AC-1 T3, T5b, T6b, T8; AC-2 T2, T5b; AC-3, AC-4 T2, T5a, T5b; AC-5, AC-7 T5a; AC-6 T5b; AC-8 T5a, T5b; AC-9 T4; AC-10 T6a, T6b; AC-11..13 T1, T6a; AC-14 T6b; AC-15 T8.
- File overlap inside a wave: none. Wave 3: T5b owns `projects.$key.$section.tsx` and `ProjectIssues.tsx`; T6b owns the epics route T0 created and `ProjectEpics.page.stories.tsx`. Every task is under 400 changed lines.

# Shell header: one header, owned by the workspace shell

Status: **draft for the lead's review, 2026-12-09.** Beads: epic dn-dof, tasks S.1-S.6 = dn-dof.1-dn-dof.6. User request: "i think the header should be a part of the shell
so you don't copypaste it". Prototype root: `../tasktracker/ui/src` (written `proto:` below). Denrei paths are from
the repo root. Line numbers are from the working tree of 2026-12-09, which includes the uncommitted P.10, T8 and
focus-fix changes. The lead commits these before S.1 starts.

## 1. Decisions (binding, from the user)

1. Scope: issue detail, epic detail and page view, with their loading and not-found states, move onto the shared
   header. My issues, Views and Inbox get a breadcrumb title and no toolbar. The Issues, Epics and Pages lists
   (already on `ProjectHeader`) move to the shell mechanism too.
2. No notification bell. It stays in the existing deferred epic dn-4fm ("Notifications: header bell and Inbox"). A
   note there says the bell goes into `ShellHeader` `actions`.
3. Issue detail shows the prototype's position "3 / 40" beside the previous and next arrows. This is an approved
   exception to the no-counters rule.
4. The page view header gets ancestor crumbs with the project mark, the prototype's `PageCrumbMenu`, "Go to page…"
   and the details toggle.
5. The prototype's `HeaderActions` is ported into `packages/kit`. Issue detail and epic detail use it.
6. Every crumb on a project screen shows the project mark (`InitialMark`). The epic crumb shows the epic mark
   (`HueDot`, the epic mark everywhere in Denrei: `EpicRow.tsx:20`, `EpicMain.tsx:30`, `PageAside.tsx:34`).

Answers of 2026-12-09 to this plan's first questions:

7. Pages nest again, as in the prototype, and nesting replaces the index page. That work is
   `docs/plans/page-nesting.md` (epic dn-hhnz). This plan keeps only the header pieces: the ancestor crumbs and
   `PageCrumbMenu` on each crumb. S.5 depends on that plan's N.2 and N.4.
8. Previous and next stay real links, so a middle click opens a new tab. They keep the prototype's look and fold
   into "More actions" at narrow widths.
9. No git features for now: there is no "Copy git branch name".
10. The page aside is renamed from "Properties" to "Details", to match the toggle (`asideLabel`). The group
    inside it keeps the title "Properties" (`PageAside.tsx:18`), as in the prototype (`proto:PageView.tsx:267,433`).
11. Go to page is L.5 / dn-8vf.5.

## 2. Current state

Every screen wraps itself in `PanelLayout` and builds its own header. `PanelLayout`
(`ui/src/layouts/PanelLayout.tsx:4-19`) has `header` and `toolbar` slots, owns the `@container/panel` and the
`SidebarToggle`. The graph shows 12 callers (`trace_path PanelLayout inbound`), and `rg` finds 5 more inline route
components that the graph does not see:

| Screen | Header today | File:line |
|---|---|---|
| Workspace home | `ViewHeader title={workspace.name}` | `ui/src/routes/$workspace/index.tsx:11` |
| Inbox, My issues, Views | `ViewHeader title="…"`, no breadcrumb | `inbox.tsx:8`, `my-issues.tsx:8`, `views.tsx:8` |
| Issues list | `ProjectHeader` + `IssueToolbar` | `projects.$key.$section.tsx:42-58`; loading `:85-90`; not found `:37` (no frame) |
| Epics list | `ProjectHeader` + `EpicsToolbar` | `projects.$key.epics.index.tsx:39-54`; loading `:29-36`; not found `:27` (no frame) |
| Pages list (All pages) | `ProjectHeader` + kit `Toolbar` | `ui/src/features/pages/HomePages.tsx:63-102` |
| Issue detail | hand-rolled `IssueHeader`: `ViewHeader` + `Breadcrumb`. It has no project mark, no position, and `Link` arrows that do not fold | `ui/src/features/issues/IssueHeader.tsx:38-71,84-103,106-124`; used at `IssuePage.tsx:242-260` |
| Issue loading / not found | skeleton title / "Issue not found", no crumbs | `IssuePage.tsx:74-84`, `:86-92` |
| Issue load error | `ErrorState` with no frame (no sidebar toggle on mobile) | `IssuePage.tsx:229-235` |
| Epic detail | hand-rolled `ViewHeader` + `Breadcrumb`. It has no project mark and no epic mark | `ui/src/features/epics/EpicPage.tsx:92-153` |
| Epic loading / not found / error | no crumbs; error has no frame | `EpicPage.tsx:33-43`, `:45-51`, `:68-75` |
| Page view | index page: `ProjectHeader`. Other pages: hand-rolled `Breadcrumb` `[homeLabel, title]`. On project pages this shows the project name with no mark. There are no ancestors, no crumb menu, no Go to page and no details toggle | `ui/src/features/pages/PageScreen.tsx:194-254` |
| Page loading / not found | skeleton / "Page not found", no crumbs | `ui/src/features/pages/PageStates.tsx:9-27` |
| Settings | `SettingsPage`, no `PanelLayout` | `ui/src/layouts/SettingsLayout.tsx:26-32` |

`ProjectHeader` (`ui/src/features/projects/ProjectHeader.tsx:15-43`) already builds the project crumb with
`InitialMark`, and builds the "Wiki" crumb when `projectKey` is absent. The project crumb is built three times:
`ProjectHeader.tsx:22-33`, `IssueHeader.tsx:40-49` and `EpicPage.tsx:98-107`.

What this plan adds: the shell renders `PanelLayout` once (`ui/src/routes/$workspace/route.tsx:88`), and screens
declare their header with `ShellHeader` (or with `ProjectHeader`, which wraps it). It also adds the kit
`HeaderActions` (with link items), `SplitView` `asideOpen`, `PageCrumbMenu` and the issue position.

## 3. Dependencies

Local (measured, `rg` and graph on 2026-12-09):

- No route has a `loader`, `staticData` or `useMatches`, and nothing uses `createPortal` (`rg` over `ui/src` and
  `packages/kit/src`: 0 hits). All screen data comes from live hooks that update in place: `useLiveFetch`
  (`ui/src/lib/live/index.ts:94`, used by `pages-data.ts:59-65`) and the TanStack DB collections behind
  `useProjectIssues` and `useProjectEpics`.
- React and React DOM 19.3.1 (`ui/package.json:27-28`). `createPortal` ships in `react-dom`, so no new dependency
  is needed.
- `SidebarToggle` throws outside its provider (`ui/src/layouts/shell-drawer.tsx:42-44`). `ShellHeader` follows the
  same pattern.
- Kit pieces reused as they are: `Breadcrumb`/`ViewHeader` (`packages/kit/src/components/app/chrome.tsx:23-114`),
  `RowMenu`/`RowMenuAction` (`row-menu.tsx:15-116`), `RowColumn` (`responsive.tsx:9-33`), `CollapsibleLabel`
  (`responsive.tsx:105-109`), `PickerPopover`/`PickerList` (`pickers/PickerList.tsx:55-105,137-152`), `HueDot`
  (`pills.tsx:68-70`), `InitialMark` (`initial-mark.tsx:25`), `Skeleton`, `Button`.
- Perf helpers: `p95ToFrameReady`, `press`, `closeWithEscape`, `OVERLAY_BUDGET_MS` (16.7 ms) and
  `INTERACTION_BUDGET_MS` (8.3 ms) in `packages/kit/src/test/perf.ts:3-4,24-56`. Example Perf story:
  `ui/src/features/pages/PageMenu.stories.tsx:76-85`.
- Page nesting: `docs/plans/page-nesting.md`. N.2 adds `parent_id` and `PageDetail.ancestors`/`children`
  (section 7 there). N.4 removes the index page and `HomeIndex`. The crumbs below use both.
- Link items in menus: Base UI ships `Menu.LinkItem` (`ui/node_modules/@base-ui/react/menu/link-item`, measured),
  and `MenuPrimitive.Item` takes a `render` element (`packages/kit/src/components/ui/dropdown-menu.tsx:75-96`). It is
  assumed, not measured, that a `Menu.Item` rendered as a router `Link` keeps `href`, the middle click and client
  navigation. S.2's story checks it. If it fails, `RowMenu` uses `MenuPrimitive.LinkItem` for link items, imported
  in `row-menu.tsx`, and `dropdown-menu.tsx` stays untouched. `LinkItem` defaults to `closeOnClick={false}`, so
  `RowMenu` passes `closeOnClick`.
- A folded link item keeps the role `menuitem` (Base UI sets it on `Item` and `LinkItem`) and carries `href`. Stories
  assert `menuitem` with `href` for folded items and `link` with `href` for inline ones.
- Go to page is task L.5 (bead dn-8vf.5, `docs/plans/pages.md:708`): the overlay `"goToPage"`, `GoToPageDialog` and
  the command `go-page`, with server search through `GET link-targets/search` (`src/routes/web.rs:63`). dn-8vf.6
  (L.6) is the live test. This plan does not specify the dialog again. The page header only opens it.

Remote: none. Assumed, not measured: React flushes a `setState` that a ref callback makes during commit before the
browser paints. This means the first mount of the shell shows no frame without a header. AC-1 checks it on the
first screenshot of every page story.

## 4. Mechanism

Three options were considered:

- **(a) Route `staticData` or `context` crumbs, read with `useMatches` in the shell.** Rejected. `staticData` is
  static per route and cannot hold an issue title or an epic name. `beforeLoad` context runs before any data and
  would hold a snapshot, not the live title. Moving the header into a `staticData` component would make it fetch a
  second time. Its actions would also lose the state that the screen body owns:
  - the epic delete dialog (`EpicPage.tsx:59,139-148,201-208`);
  - the duplicate picker and "Add sub-issue" (`IssuePage.tsx:115-117,253-257`);
  - Move to (`PageScreen.tsx:117,228-249`);
  - the details toggle, which must reach `SplitView` in the body.

  The issue position also comes from `ordered`, which `ProjectIssuePage` already computes
  (`IssuePage.tsx:106,113`). The workaround is to lift that state into the URL or a store, and that is more code
  than the whole slot.
- **(c) The loader returns header data.** Rejected. No route has a loader (section 3), and a loader would add a
  second data path beside the live hooks. Its data is a snapshot, so after a live rename the header would show the
  old title while the body shows the new one. Actions still cannot come from a loader.
- **(b) A header slot that screens fill: chosen.** The shell renders `PanelLayout` once. `PanelLayout` holds two
  empty slot elements: the header row and the toolbar row. A screen renders `<ShellHeader crumbs actions toolbar />`
  anywhere in its tree, and `ShellHeader` portals into the slots. The header stays in the screen's React tree, so
  dynamic crumbs, live data and component state work with no change. The DOM lives in the shell, so the frame, the
  `@container/panel`, the sidebar toggle and the rows exist once. Loading, not-found and error states render their
  own `ShellHeader` with the crumbs they know. This removes every `PanelLayout` wrapper (17 call sites) and the
  three copies of the project crumb, and adds about 40 lines.

Rules of the mechanism:

- One `ShellHeader` (or `ProjectHeader`) is mounted per screen. When a branch changes (loading to loaded), the old
  header unmounts and the new one mounts in the same commit.
- A screen with no `ShellHeader` (for example the in-shell `RouteNotFound`, `ui/src/router.tsx:18-22`) shows the
  header row with only the sidebar toggle. Today it shows nothing. This is accepted.
- Settings keep `SettingsPage`. The shell renders `PanelLayout` only when `!isSettings` (`route.tsx:31`).
- The toolbar row is the second slot. A list passes `toolbar` to its header, and the toolbar portals under the
  header row. This is the same place as the old `PanelLayout` `toolbar` prop (`PanelLayout.tsx:13`).
- `ShellHeader` is the first child of the screen root, outside any element with key or focus handlers. React
  bubbles events from a portal through the component tree, so a header inside the editor's `onKeyDown` container
  would get the editor's keys.

## 5. Types and components

### 5.1 `ui/src/layouts/PanelLayout.tsx` (the shell frame and the header declaration)

```tsx
import { Breadcrumb, type BreadcrumbItem, ViewHeader } from "@denrei/kit/components/app/chrome"
import { createContext, type ReactNode, useContext, useMemo, useState } from "react"
import { createPortal } from "react-dom"
import { SidebarToggle } from "./shell-drawer"

type PanelSlots = { header: HTMLElement | null; toolbar: HTMLElement | null }

const PanelSlotsContext = createContext<PanelSlots | undefined>(undefined)

type PanelLayoutProps = { children: ReactNode }

export function PanelLayout({ children }: PanelLayoutProps) {
    const [header, setHeader] = useState<HTMLElement | null>(null)
    const [toolbar, setToolbar] = useState<HTMLElement | null>(null)
    const slots = useMemo(() => ({ header, toolbar }), [header, toolbar])

    return (
        <PanelSlotsContext value={slots}>
            <div className="@container/panel flex min-h-0 flex-1 flex-col">
                <div className="flex shrink-0 items-center lg:contents">
                    <SidebarToggle className="ml-2 shrink-0" />
                    <div ref={setHeader} className="min-w-0 flex-1 lg:contents" />
                </div>
                <div ref={setToolbar} className="contents" />
                <div className="flex min-h-0 flex-1">
                    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto">{children}</div>
                </div>
            </div>
        </PanelSlotsContext>
    )
}

export type ShellHeaderProps = {
    crumbs: readonly BreadcrumbItem[]
    menu?: ReactNode
    actions?: ReactNode
    toolbar?: ReactNode
}

export function ShellHeader({ crumbs, menu, actions, toolbar }: ShellHeaderProps) {
    const slots = useContext(PanelSlotsContext)
    if (!slots) throw new Error("ShellHeader must be used within a PanelLayout")

    const title = (
        <>
            <Breadcrumb items={crumbs} />
            {menu}
        </>
    )
    return (
        <>
            {slots.header && createPortal(<ViewHeader title={title} actions={actions} />, slots.header)}
            {toolbar && slots.toolbar && createPortal(toolbar, slots.toolbar)}
        </>
    )
}
```

`menu` is the "…" beside the crumbs (`proto:features/issue/IssueHeader.tsx:67-71`). Its only user is the issue menu.

### 5.2 `ui/src/routes/$workspace/route.tsx` (the shell)

```tsx
            {isSettings ? <Outlet /> : <PanelLayout><Outlet /></PanelLayout>}
```

This replaces the bare `<Outlet />` at `route.tsx:88`.

### 5.3 `ui/src/features/projects/ProjectHeader.tsx`

```tsx
export type ProjectHeaderProps = ShellHeaderProps & { workspace: string; projectKey?: string }

export const ProjectHeader = memo(function ProjectHeader({ workspace, projectKey, crumbs, ...header }: ProjectHeaderProps) {
    // root crumb unchanged: ProjectHeader.tsx:21-40
    return <ShellHeader {...header} crumbs={[root, ...crumbs]} />
})
```

This replaces `ProjectHeader.tsx:8-13,42`. Every project screen uses `ProjectHeader`, so each one gets the project
mark from one place.

### 5.4 `packages/kit/src/components/app/responsive.tsx`: `HeaderActions` (port of `proto:components/app/responsive.tsx:390-487`)

```tsx
// row-menu.tsx: RowMenuAction gains a link variant, rendered as <DropdownMenuItem render={action.render}>
    | { type: "link"; id: string; label: string; render: ReactElement }

// responsive.tsx
export type HeaderAction = { id: string; label: string; icon: ReactNode; render: ReactElement }

export type HeaderActionsProps = {
    primary?: ReactNode
    secondary?: readonly HeaderAction[]
    menu?: readonly RowMenuAction[]
}

export function HeaderActions({ primary, secondary = [], menu = [] }: HeaderActionsProps) {
    const folded: RowMenuAction[] = [
        ...secondary.map(({ id, label, render }) => ({ type: "link" as const, id, label, render })),
        ...(secondary.length > 0 && menu.length > 0 ? [{ type: "separator" as const, id: "folded-separator" }] : []),
        ...menu,
    ]
    return (
        <div className="flex items-center gap-1">
            {folded.length > 0 && (
                <>
                    <div className="@xl/panel:flex hidden items-center gap-1">
                        {secondary.map((action) => (
                            <Button
                                key={action.id}
                                variant="ghost"
                                size="icon-sm"
                                aria-label={action.label}
                                title={action.label}
                                render={action.render}
                                className="text-fg-tertiary hover:text-fg-primary"
                            >
                                {action.icon}
                            </Button>
                        ))}
                        {menu.length > 0 && <RowMenu getActions={() => menu} />}
                    </div>
                    <div className="@xl/panel:hidden flex">
                        <RowMenu getActions={() => folded} />
                    </div>
                </>
            )}
            {primary}
        </div>
    )
}
```

Secondary actions are links (the one caller, issue previous and next, needs a real `href`), like
`BreadcrumbItem.render` (`chrome.tsx:27`). Inline they render as `Button render={<Link …/>}`, as
`IssuePage.tsx:270-277` already does. Folded they are link items. Folded items drop their icon, because menu items
are text only. The "…" keeps `RowMenu`'s default name, "More actions".

### 5.5 `SplitView` aside toggle (port of `proto:components/app/responsive.tsx` `asideOpen`)

```tsx
export type SplitViewProps = { /* existing fields, responsive.tsx:35-43 */ asideOpen?: boolean }
// body: `asideOpen = true` in the parameters; `{asideOpen && <aside …>…</aside>}` around responsive.tsx:80-100
```

### 5.6 Issue header (`ui/src/features/issues/IssueHeader.tsx`)

```tsx
export type IssuePosition = { current: number; total: number }

export type IssueHeaderProps = {
    workspace: string
    projectKey: string
    issueKey: string
    parentKey?: string
    title?: string
    status?: StatusIconData
    position?: IssuePosition
    previousKey?: string
    nextKey?: string
    onAddSubIssue?: () => void
    onDelete?: () => void
}
```

- `projectName` is removed, because `ProjectHeader` resolves the project from `projectKey`. `NeighborLink`
  (`IssueHeader.tsx:106-124`) is deleted.
- It renders `<ProjectHeader workspace projectKey crumbs={[parent?, current]} menu={onDelete && <RowMenu …/>}
  actions={<>{position && <RowColumn priority={2}><span className="tabular mr-1 text-fg-tertiary
  text-meta">{current} / {total}</span></RowColumn>}<HeaderActions secondary={neighbors} /></>} />`.
- `neighbors` holds `{ id: "previous", label: "Previous issue", icon: <ArrowUp />, render: <Link
  to="/$workspace/issue/$key" params={{ workspace, key: previousKey }} /> }` and the matching "next" item. An item
  is present only when its key is set.
- `IssuePage.tsx:242-260` passes `position={position >= 0 ? { current: position + 1, total: ordered.length } :
  undefined}`.

The "…" menu beside the crumbs keeps its items (`IssueHeader.tsx:72-82`).

### 5.7 Epic header (`ui/src/features/epics/EpicPage.tsx`)

```tsx
const epicsCrumb: BreadcrumbItem = {
    id: "epics",
    label: "Epics",
    render: <Link to="/$workspace/projects/$key/$section" params={{ workspace, key: projectKey, section: "epics" }} />,
}

<ProjectHeader
    workspace={workspace}
    projectKey={project.key}
    crumbs={[epicsCrumb, { id: epic_id, label: epic.title, icon: <HueDot hue={epic.hue} /> }]}
    actions={
        <HeaderActions
            primary={
                <>
                    <AddIssuesPicker {/* props unchanged, EpicPage.tsx:124-133 */}>
                        <Button variant="outline">Add issues</Button>
                    </AddIssuesPicker>
                    <Button onClick={newIssue}>
                        <Plus />
                        <CollapsibleLabel>New issue</CollapsibleLabel>
                    </Button>
                </>
            }
            menu={[{ id: "delete", label: "Delete epic", destructive: true, onSelect: () => setConfirmingDelete(true) }]}
        />
    }
/>
```

The `epicsCrumb` link is the one at `EpicPage.tsx:112-115`. `EpicLoading`, `EpicNotFound` and the error branch take
`workspace` and `projectKey` and render `ProjectHeader` with `[epicsCrumb, X]`. X is the skeleton crumb, then
`{ label: "Not found" }`, then nothing for the error.

### 5.8 Page header (`ui/src/features/pages/`)

```tsx
// PageCrumbMenu.tsx (port of proto:features/pages/PageCrumbMenu.tsx:10-106)
export type PageCrumbMenuProps = {
    workspace: string
    project_id: string | null          // the home whose pages the menu lists
    crumb: PageCrumbData               // page-nesting.md section 8: { page_id, title, icon }
    isCurrent: boolean                 // current page: lists siblings and subpages; ancestor: itself and subpages
    selectedId: string                 // the open page, or the ancestor's child on the path to it
}

// PageMenu.tsx: PageMenuProps (PageMenu.tsx:5-11) gains
    isDetailsOpen: boolean
    onToggleDetails: () => void
    onGoToPage: () => void
```

- **`PageCrumbMenu` trigger.** A ghost `Button` with the crumb's emoji, title (`|| "Untitled"`), and a
  `ChevronDown` on the current crumb only. It is named `` `${title}: pages nearby` `` (current) or `` `${title}:
  open or pick a subpage` `` (ancestor), and styled as `proto:PageCrumbMenu.tsx:36-47`.
- **`PageCrumbMenu` content.** `PickerPopover` + `PickerList`, mounted only while open, built from
  `useHomePages(workspace, project_id, false)` (the home list with `parent_id` and `sort_order`). The options are
  text only and in `sort_order`.
  - An ancestor lists itself (no group), then its subpages (group "Subpages").
  - The current page lists its siblings (group "In <parent title>", or "Top-level pages"), then its subpages.
  - `selectedId` is checked. The placeholder is "Jump to page…".
  - `emptyText` is "Loading…" while the list loads, else "No pages found".
  - Picking a page calls `navigate(pageLink(workspace, picked))`.
- **Page crumbs.** `PageView` renders `ProjectHeader` with `projectKey={page.home === WIKI_HOME ? undefined :
  page.home}` and the crumbs:
  - `{ id: "pages", label: "Pages", render: <Link {...homeLink} /> }`, where `homeLink` is the home's page list. A
    Wiki page has no "Pages" crumb: the "Wiki" crumb already links to the Wiki's page list (`/acme/wiki` after
    page-nesting N.4);
  - then one crumb per `page.ancestors`, with `id: ancestor.page_id` and `label: <PageCrumbMenu isCurrent={false}
    selectedId={next ancestor or page_id} … />`;
  - then the current page, with `id: page_id` and `label: <PageCrumbMenu isCurrent selectedId={page_id} … />`.

  A trashed page shows the plain titles, with no menus (`proto:PageView.tsx:94-131`).
- **Header actions** for pages that are not trashed:
  - The "Go to page…" icon button (`FileSearch`, `openOverlay("goToPage")`), hidden below `@xl/panel`.
  - The details toggle (`PanelRight`, `aria-pressed`, "Show details" / "Hide details"), hidden below `@xl/panel`.
  - `PageMenu`, which gains "Go to page…" and "Show details" / "Hide details" after a separator, after "Copy link"
    (`proto:PageView.tsx:163,187-195,205-218`).
- **Details state.** `const [isDetailsOpen, setDetailsOpen] = useState(() => localStorage.getItem(DETAILS_KEY) !==
  "closed")`, where `DETAILS_KEY = "denrei.page.details"`. The toggle writes `"open"` or `"closed"`. `SplitView`
  gets `asideOpen={isDetailsOpen}` and `asideLabel="Details"`, the prototype's name, so that the toggle and the
  aside use the same word.
- **States.**
  - `PageStates.tsx` keeps only the bodies: `PagesNotFound` and `PagesLoading` lose their `PanelLayout` and
    `ViewHeader`.
  - Each caller renders its header: `PageById` and `PageScreen` (unparsable ref) use `ShellHeader crumbs={[{
    label: "Page not found" }]}` and a skeleton crumb while loading. The `PageById` load error branch
    (`PageScreen.tsx:67-75`) uses `ShellHeader crumbs={[{ label: "Pages" }]}`.
  - `HomePages` uses `ProjectHeader projectKey={projectKey} crumbs={[{ label: "Pages" }]}`. In S.1, `HomeIndex`
    and `IndexById` still exist, and they render the same header. Page-nesting N.4 deletes them.

## 6. How the pieces connect

1. `WorkspaceShell` (`route.tsx`) renders `AppShell` → `PanelLayout` → `<Outlet />`. `PanelLayout` stays mounted
   across navigations between non-settings routes.
2. `PanelLayout` stores its two slot elements in `PanelSlotsContext`.
3. The route component renders a screen, and the screen renders one `ProjectHeader` or `ShellHeader` in each
   branch. `ProjectHeader` prepends the project or Wiki crumb and renders `ShellHeader`.
4. `ShellHeader` reads `PanelSlotsContext` and portals `ViewHeader(Breadcrumb(crumbs) + menu, actions)` into the
   header slot, and `toolbar` into the toolbar slot.
5. `actions` may hold `HeaderActions` (kit). `HeaderActions` composes `Button` (inline secondary actions) and
   `RowMenu` (the folded "…" and the `menu` entries).
6. Page details: `PageView` state `isDetailsOpen` goes to the header toggle and `PageMenu`
   (`isDetailsOpen`/`onToggleDetails`), and to `SplitView` `asideOpen`.
7. Go to page: the header button and the `PageMenu` item call `openOverlay("goToPage")`
   (`ui/src/commands/overlay-store.ts:24`, name added by L.5). L.5's `GoToPageDialog` reacts to it.

## 7. Mockups

```
Issue, ≥ @xl/panel
[≡] [M] Mobile app › MOB-7 › ◐ MOB-12 Login button does nothing on Safari  ···        3 / 40   ↑  ↓
Issue, < @xl/panel (position hidden, arrows folded into "More actions": Previous issue, Next issue)
[≡] ‹ MOB-7  ◐ MOB-12 Login button…  ···                                                     ···

Epic, ≥ @xl/panel
[≡] [M] Mobile app › Epics › ● Checkout redesign            ···  [Add issues] [+ New issue]
Epic, < @md/panel
[≡] ‹ Epics  ● Checkout redesign                            ···  [Add issues] [+]

Page (project), ≥ @xl/panel
[≡] [M] Mobile app › Pages › Mobile handbook › Release checklist ▾       ⌕   ▣   ···
Page (Wiki)
[≡] 📖 Wiki › Runbook ▾                                                   ⌕   ▣   ···
Page, < @xl/panel (Go to page and the details toggle are only in "···")
[≡] ‹ Pages  Release checklist ▾                                                  ···

Crumb menu (open on "Release checklist ▾")
┌ Jump to page… ───────────────┐
│ In Mobile handbook           │
│   On-call                    │
│   Release checklist       ✓  │
│ Subpages                     │
│   Rollback steps             │
└──────────────────────────────┘

Inbox / My issues / Views / Home
[≡] Inbox
```

The narrow crumb behavior (back chevron, only the last two crumbs) is the existing `Breadcrumb`
(`chrome.tsx:67-101`) and does not change.

## 8. Flows

1. **List to issue.** A click on a row unmounts `ProjectSectionRoute`, which removes its header and toolbar from
   the slots. `IssuePage` mounts. While the projects load, `IssueLoading` portals "[M] Mobile app › MOB-12"
   (`projectKey` parsed from the key). `ProjectIssuePage` resolves the issue, and `IssueHeader` portals the full
   crumbs, the menu, "3 / 40" and the arrows. Each step is one commit, and the header row is never empty.
2. **Next issue.** At ≥ @xl/panel, ↓ is a link to the next key; a middle click opens it in a new tab. Below that
   width, "More actions" → "Next issue" is the same link. `ProjectIssuePage` re-keys (`IssuePage.tsx:63`), and the
   header updates.
3. ~~Copy git branch name~~: removed (decision 9).
4. **Delete epic.** "More actions" → "Delete epic" sets `isConfirmingDelete`. The `ConfirmDialog` is in the body
   (`EpicPage.tsx:201-208`). Confirm navigates to Epics and deletes (`EpicPage.tsx:83-89`).
5. **Crumb menu.** A click on "Release checklist ▾" opens the popover and mounts the list. `useHomePages` serves
   the cache or fetches. Picking "Rollback steps" navigates with `pageLink`. A click on the ancestor "Mobile
   handbook" lists it and its subpages. `PageScreen` re-keys by `page_id`
   (`PageScreen.tsx:60`).
6. **Go to page.** A click on ⌕, or "···" → "Go to page…", calls `openOverlay("goToPage")`. L.5's dialog opens.
7. **Details.** A click on ▣ (or the menu item) flips `isDetailsOpen` and writes `denrei.page.details`.
   `SplitView` drops or restores the aside. After a reload, the choice stays.
8. **Not found.** `/acme/issue/MOB-999` → 404 → `IssueNotFound` portals "[M] Mobile app › MOB-999" over
   `NotFoundState`. `/acme/projects/MOB/epics/<unknown>` → "[M] Mobile app › Epics › Not found". An unparsable page
   ref gives "Page not found".

## 9. Acceptance criteria

```
AC-1  As a member, I want one header in the same place on every workspace screen, so that moving between
      screens never redraws the frame.
      GIVEN any route under /$workspace except settings WHEN it renders (loaded, loading, not found, error)
      THEN `main` holds exactly one <header>, inside the shell's PanelLayout, and the sidebar toggle shows
      below lg.
      Verify by: `rg -l "PanelLayout" ui/src` lists only layouts/PanelLayout.tsx, routes/$workspace/route.tsx and
      ui/src/test/screen-story.tsx; `settled()` (ui/src/test/screen-story.tsx:63-71) waits for exactly one `header`
      in `main`, so every *.page.stories play checks it; screenshots at 375 and 1280.

AC-2  As a member, I want Inbox, My issues, Views and the workspace home to show their name as a breadcrumb.
      GIVEN /acme/inbox WHEN it renders THEN the header holds a Breadcrumb nav with the current crumb "Inbox"
      and no toolbar row. The same applies to "My issues", "Views" and the workspace name.
      Verify by: AppShell story and screenshots.

AC-3  As a member, I want the Issues, Epics and Pages lists to keep their header and toolbar.
      GIVEN the Issues list WHEN it renders THEN the header shows "[mark] Mobile app › Issues" and "New issue",
      and the toolbar row below it holds tabs and filters, as before. The same applies to Epics and All pages.
      Verify by: the existing Issues, Epics and HomePages page stories pass unchanged.

AC-4  As a member, I want the issue crumbs to show the project mark, the parent and the issue.
      GIVEN MOB-12 with parent MOB-7 WHEN it opens THEN the crumbs are "[mark] Mobile app › MOB-7 › ◐ MOB-12
      <title>", and the first two are links.
      Verify by: IssueHeader story WithParent; Issue page story Default.

AC-5  As a member, I want to see where the issue sits in its list (approved exception to no-counters).
      GIVEN MOB-12 is 3rd of 40 in list order WHEN the panel is ≥ @xl THEN "3 / 40" shows left of the arrows;
      below @xl it is hidden. GIVEN the issue is not in the ordered list THEN no position shows.
      Verify by: IssueHeader stories Default and Narrow; screenshot at 375.

AC-6  As a keyboard and touch user, I want previous and next at every width.
      GIVEN a middle issue WHEN the panel is ≥ @xl THEN the links "Previous issue" and "Next issue" show, each
      with the neighbor's href; below @xl both are link items of "More actions" with the same href. GIVEN the
      first issue THEN "Previous issue" is absent. Clicking "Next issue" opens the next issue.
      Verify by: IssueHeader stories First, Last (role "link", href), Narrow (role "menuitem", href); the existing
      link asserts in
      Issue.page.stories.tsx:349-350,485-489 pass unchanged.

AC-7  Removed: no git features (decision 9).

AC-8  As a member, I want the issue's loading and not-found states to keep the crumbs.
      GIVEN /acme/issue/MOB-999 WHEN it is loading THEN the crumbs are "[mark] Mobile app › MOB-999"; WHEN the
      API says 404 THEN the crumbs are the same over "Issue not found". GIVEN /acme/issue/nonsense THEN the
      crumbs are "nonsense" with no project crumb. GIVEN a load error THEN the crumbs are the same over
      ErrorState.
      Verify by: Issue page stories Loading, NotFound, LoadError.

AC-9  As a member, I want the epic header to show the project and epic marks and fold its actions.
      GIVEN epic "Checkout redesign" WHEN it opens THEN the crumbs are "[mark] Mobile app › Epics › ● Checkout
      redesign", with "Add issues" and "New issue" inline and "More actions" holding only "Delete epic";
      below @md "New issue" is icon-only. Choosing "Delete epic" opens the confirm dialog.
      Verify by: Epic page stories HeaderActions, HeaderActionsMobile, DeleteConfirm.

AC-10 As a member, I want the epic's loading, not-found and error states to keep the crumbs.
      GIVEN an unknown epic id THEN the crumbs are "[mark] Mobile app › Epics › Not found"; WHEN loading THEN
      "[mark] Mobile app › Epics › <skeleton>"; WHEN the list fails THEN "[mark] Mobile app › Epics".
      Verify by: Epic page stories Loading, NotFound, LoadError.

AC-11 As a member, I want a page's crumbs to say where the page lives.
      GIVEN MOB page C under B under A WHEN it opens THEN the crumbs are "[mark] Mobile app › Pages › A › B ›
      C ▾", never "Wiki". GIVEN a top-level Wiki page THEN they are "Wiki › <title> ▾". GIVEN a trashed
      page THEN the crumbs are plain titles with no menus.
      Verify by: PageScreen page stories Default, Nested, WikiPage, Trashed.

AC-12 As a member, I want to move around the page tree from the crumbs.
      GIVEN A › B with B's siblings B2 and B's subpage C, and B open WHEN I click "B ▾" THEN "In A" lists B
      (checked) and B2, "Subpages" lists C, text only; picking B2 opens B2. WHEN I click the ancestor "A" THEN it
      lists A and its subpages, with B checked. WHEN the list is still loading THEN it says "Loading…". The
      popover opens within OVERLAY_BUDGET_MS (p95).
      Verify by: PageCrumbMenu stories Open, Loading, Empty, Perf; PageScreen page story CrumbMenuNavigates.

AC-13 As a member, I want "Go to page…" in the page header.
      GIVEN a live page WHEN the panel is ≥ @xl THEN a "Go to page…" button shows; below @xl it is only in
      "Page actions". Either one opens the Go to page dialog of L.5.
      Verify by: PageScreen page story GoToPageFromHeader; PageMenu story Open.

AC-14 As a reader, I want to hide or show the page details aside and have the choice remembered.
      GIVEN a live page with details shown WHEN I click "Hide details" THEN the aside is gone, the button is
      aria-pressed=false and reads "Show details"; after a reload it stays hidden. The click reaches the next
      frame within INTERACTION_BUDGET_MS (p95), and the editor does not re-render.
      Verify by: PageScreen page stories DetailsToggle, DetailsRemembered, DetailsTogglePerf.

AC-15 As a member, I want the page's loading and not-found states to keep a crumb.
      GIVEN /acme/pages/<missing> THEN the crumb is "Page not found"; WHEN loading THEN a skeleton crumb; WHEN
      the load fails THEN the crumb is "Pages" over the error; GIVEN /acme/projects/MOB/pages while it loads THEN
      "[mark] Mobile app › Pages".
      Verify by: PageScreen stories MissingPage, NotFoundWithoutRequest, Loading, LoadError; HomePages page story
      Loading.

AC-16 As a library user, I want HeaderActions to be domain-free and fold by panel width.
      GIVEN secondary link actions and menu entries WHEN the panel is ≥ @xl THEN secondary actions are icon
      links with their href and the menu is one "More actions"; below @xl one "More actions" holds the secondary
      actions as link items (text only, same href), a separator, then the menu entries. The folded menu opens within OVERLAY_BUDGET_MS (p95).
      Verify by: kit stories HeaderActions Desktop/Tablet/Mobile, WithMenu Desktop/Mobile, Perf; `rg -i
      "issue|epic|page|project" packages/kit/src/components/app/responsive.tsx` finds no new hits.

AC-17 As an admin, I want settings unchanged.
      GIVEN /acme/settings/members WHEN it renders THEN there is no PanelLayout header row.
      Verify by: existing settings page stories pass.
```

## 10. Struck

- ~~Route `staticData`/`context` crumbs with `useMatches`~~ and ~~loader header data~~: see section 4.
- ~~A context store that screens `set` header data into~~: it renders twice per change and needs an effect. The
  portal needs neither.
- ~~Notification bell~~: dn-4fm (deferred epic) owns it.
- ~~Prototype `GoToPage` popover with a client-side outline~~: L.5's dialog with server full-text search is the
  approved design (`pages.md:144,193,707`).
- ~~Prev/next as buttons, as in the prototype~~: they stay links (decision 8). The folded menu holds link items.
- ~~`onSelect` secondary actions~~: the only caller needs links.
- ~~Wrap-around prev/next (`proto:IssueHeader.tsx:32-33`)~~: Denrei keeps no arrow at the ends (today's behavior).
- ~~`HeaderActions` `fold`, `className`, `disabled`, `hint`~~: no caller. ~~A `menuLabel` prop~~: "More actions" is
  enough, and the epic story is updated.
- ~~Leading icons in folded and crumb menus~~: menu items are text only.
- ~~"Copy git branch name" and any git feature~~: decision 9.
- ~~⌘I for details~~: no command is asked for. A later bead may add it.
- ~~Details open only on windows ≥ 1280 px (`proto:PageView.tsx:78-81`)~~: the stacked layout already collapses
  the aside, so the default is open.
- ~~Headers on settings~~: settings have their own layout.

## 11. Review record

- 2026-12-09: written by the planning agent from the audit the lead confirmed.
- 2026-12-09: reviewed with `docs/plans/page-nesting.md` by an independent general-purpose agent that read the
  code, not this plan's conclusions. Verdict: sound after fixes; no blockers. Applied:
  - folded link items are `menuitem` with `href`, and `LinkItem` gets `closeOnClick` (section 3, AC-6);
  - `settled()` waits for one header, and one shared story decorator (S.1, AC-1);
  - the portal placement rule (section 4);
  - the epic mockup puts "···" before the primary buttons, as `proto:components/app/responsive.tsx:446-460` does;
  - page crumbs carry `id: page_id`; a Wiki page has no "Pages" crumb (5.8, AC-11);
  - the `PageById` load error branch has a header and an AC (5.8, AC-15);
  - Go to page is at `pages.md:708`; the aside group title stays "Properties" (decision 10).

## 12. Open questions (resolved)

- ~~OQ-1 Pages are flat, so the ancestor crumbs have no data.~~ Resolved by the user 2026-12-09: nesting comes
  back (decision 7, `docs/plans/page-nesting.md`).
- ~~OQ-2 Decision 4 names Go to page as "L.6 / dn-8vf.6".~~ Resolved: Go to page is L.5 / dn-8vf.5. L.6 is its
  live test. S.5 depends on dn-8vf.5, which is pulled forward: priority raised, and no second bead.
- ~~OQ-3 Branch name format.~~ Moot: no git features (decision 9).
- ~~OQ-4 The details toggle says "details" but the aside is labeled "Properties".~~ Resolved by the user
  2026-12-09: the page aside is "Details" (decision 10); its group keeps "Properties", as in the prototype. Issue
  and epic asides keep "Properties".

## 13. Tasks

Each task stays under about 400 changed lines. S.1 is the largest (about 330) because the `PanelLayout` change has
to reach every caller in one compile. If S.1 grows past 400, the builder stops and reports. Every builder runs
`just fmt`, `just verify`, `just ui-test`, `just ui-perf` for Perf stories, and takes screenshots at 375 and 1280 in
light and dark of each changed story.

- **S.1 Shell frame and ShellHeader.**
  - `PanelLayout` becomes the slot frame and `ShellHeader` is added (5.1). The shell renders it (5.2).
    `ProjectHeader` renders `ShellHeader` (5.3).
  - Every caller drops `PanelLayout`. The header element moves into the screen branch unchanged, except that
    `ViewHeader title="X"` becomes `ShellHeader crumbs={[{ label: "X" }]}` and `IssueHeader`'s `ViewHeader`
    becomes `ShellHeader` with `menu`.
  - Lists pass `toolbar` to `ProjectHeader`. List not-found states render `ProjectHeader projectKey={key}
    crumbs={[]}`.
  - `PageStates` keep only bodies, and their callers render the header (5.8 "States").
  - Story wrappers that mount screens or headers without the route tree use one shared decorator in
    `ui/src/test/screen-story.tsx`: `ShellDrawerProvider` + `PanelLayout`. `settled()` there also waits for exactly
    one `header` in `main` (AC-1).
  - The `list-filters` skill text changes from "its `PanelLayout` header" and "the `PanelLayout` `toolbar` slot"
    to `ProjectHeader` `toolbar`.
  - Files:
    - `ui/src/layouts/PanelLayout.tsx`, `ui/src/layouts/AppShell.stories.tsx`, `ui/src/test/screen-story.tsx`
    - `ui/src/routes/$workspace/route.tsx`, `index.tsx`, `inbox.tsx`, `my-issues.tsx`, `views.tsx`,
      `projects.$key.$section.tsx`, `projects.$key.epics.index.tsx`
    - `ui/src/features/projects/ProjectHeader.tsx`, `ProjectHeader.stories.tsx`
    - `ui/src/features/pages/HomePages.tsx`, `PageScreen.tsx`, `PageStates.tsx`, `PageStates.stories.tsx`
    - `ui/src/features/issues/IssueHeader.tsx`, `IssueHeader.stories.tsx`, `IssuePage.tsx`,
      `Issue.page.stories.tsx` (wrappers at `:781`, `:856`)
    - `ui/src/features/epics/EpicPage.tsx`
    - `.apm/skills/list-filters/SKILL.md`, then `just install-skills`
  - Spec correction: settings screens render `SettingsPage` with no shell header (the `bg-settings-panel` frame), so `settled()` skips the one-header check there.
  - ACs: AC-1, 2, 3, 17.
  - Source: sections 4, 5.1-5.3, 5.8 "States".
  - Depends on: the lead's commit of the working tree (dn-7b7.11 T8, dn-bpa.11 P.10, focus fix).
- **S.2 Kit HeaderActions.** Port 5.4 into `packages/kit/src/components/app/responsive.tsx`, and the `link` variant
  into `packages/kit/src/components/app/row-menu.tsx`.
  - Stories in `responsive.stories.tsx`: Desktop, Tablet and Mobile; WithMenu Desktop and Mobile; Dark; and a Perf
    story that opens the folded menu. Every story asserts the links' `href`.
  - Stories in `row-menu.stories.tsx`: a LinkItem story.
  - ACs: AC-16.
  - Source: sections 3 ("Link items") and 5.4; `proto:components/app/responsive.tsx:390-487`,
    `proto:components/app/responsive.stories.tsx:200-267`.
  - Depends on: none (∥ S.1).
- **S.3 Issue header.** Implement 5.6: `ProjectHeader` crumbs, the position, and `HeaderActions` with link
  neighbors. In `IssuePage`, `IssueLoading`, `IssueNotFound` and the error
  branch take `issueKey` and render `ProjectHeader` with the parsed `projectKey` and `[{ label: issueKey }]`. An
  unparsable key gets `ShellHeader` with `[{ label: issueKey }]`.
  - Files: `ui/src/features/issues/IssueHeader.tsx`, `IssueHeader.stories.tsx`, `IssuePage.tsx`,
    `Issue.page.stories.tsx`.
  - ACs: AC-4, 5, 6, 8.
  - Source: section 5.6, flows 1, 2, 8; `proto:features/issue/IssueHeader.tsx:25-127`.
  - Depends on: S.1, S.2.
- **S.4 Epic header.** Implement 5.7: crumbs with both marks, `HeaderActions` (primary: Add issues and New issue;
  menu: Delete epic), and state headers. Epic stories change "Epic actions" to "More actions"; add a LoadError
  story.
  - Files: `ui/src/features/epics/EpicPage.tsx`, `Epic.page.stories.tsx`.
  - ACs: AC-9, 10.
  - Source: section 5.7, flows 4, 8; `proto:routes/$workspace/p/$key/epics/$epic.tsx:23-56`,
    `proto:features/epics/EpicDetail.tsx:113-203`.
  - Depends on: S.1, S.2.
- **S.5 Page header.** Implement 5.5 and 5.8: `SplitView` `asideOpen` with a kit story; `PageCrumbMenu` with
  stories (Closed, Open, Loading, Empty, Long title, Dark, Perf); `PageMenu`'s new items and stories; and
  `PageView`'s ancestor crumbs, Go to page button, details toggle (aside renamed "Details") and state headers.
  - Files: `packages/kit/src/components/app/responsive.tsx`, `responsive.stories.tsx`,
    `ui/src/features/pages/PageCrumbMenu.tsx`, `PageCrumbMenu.stories.tsx`, `PageMenu.tsx`, `PageMenu.stories.tsx`,
    `PageScreen.tsx`, `PageScreen.page.stories.tsx`.
  - ACs: AC-11 to AC-15.
  - Source: sections 5.5, 5.8, flows 5-8; `proto:features/pages/PageView.tsx:75-226`,
    `proto:features/pages/PageCrumbMenu.tsx:24-106`.
  - Depends on: S.1, S.2 (same kit file), dn-8vf.5 (L.5 Go to page overlay), page-nesting N.2 (dn-hhnz.2:
    `parent_id`, `ancestors`) and N.4 (dn-hhnz.4: no index page).
- **S.6 Live test and ship.**
  - `just deploy-dev`. Check every screen in the table in section 2 at 375 and 1280, light and dark, with flows
    1-8.
  - `FEATURES.md`: the Shell header line becomes ✅.
  - Close the beads.
  - Source: sections 8 and 9.
  - Depends on: S.3, S.4, S.5.

Related: dn-k9m ("prev/next label flips across reloads") comes from the neighbor order, which depends on the cached
list. "3 / 40" shows the same order. S.3 does not fix it. Re-check it in S.6.

## 14. Self-consistency check

- Every type in the prose appears in a code block: `ShellHeaderProps`, `PanelLayoutProps`, `ProjectHeaderProps`,
  `HeaderAction`, the `RowMenuAction` link variant, `HeaderActionsProps`, `SplitViewProps.asideOpen`,
  `IssuePosition`, `IssueHeaderProps`, `PageCrumbMenuProps`, the new `PageMenuProps` fields and `DETAILS_KEY`.
  `PageCrumbData` is in page-nesting.md section 8.
- Every field has a user:
  - `ShellHeaderProps`: `crumbs` (all screens), `menu` (issue), `actions` (lists, issue, epic, page), `toolbar`
    (three lists).
  - `HeaderActionsProps`: `primary` (epic), `secondary` (issue), `menu` (epic).
  - `asideOpen`: page view. `position`: issue. `HeaderAction.render` and the link variant: issue neighbors.
  - `PageCrumbMenuProps`: `project_id`, `crumb`, `isCurrent`, `selectedId` (page crumbs).
  - `PageMenuProps`: `isDetailsOpen`/`onToggleDetails`/`onGoToPage` (page view).
- Routes and files named in sections 5, 6 and 8 all appear in the task file lists. `openOverlay("goToPage")`
  exists only after dn-8vf.5, which S.5 depends on.

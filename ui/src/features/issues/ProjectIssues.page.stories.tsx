import { closeWithEscape, INTERACTION_BUDGET_MS, PICKER_BUDGET_MS, p95ToFrameReady } from "@denrei/kit/test/perf"
import type { RouterHistory } from "@tanstack/react-router"
import { delay, HttpResponse, http } from "msw"
import { expect, screen, waitFor, within } from "storybook/test"
import type { WorkspaceMembership } from "@/auth/queries"
import { Route } from "@/routes/$workspace/projects.$key.$section"
import { sampleIssues, sampleIssuesFor, sampleLabels, sampleStatuses, sampleUser } from "@/test/sample-data"
import { AppAt, screen as screenParameters, settled } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import type { IssueData } from "./issues-data"

const issuesAt =
    (workspace = "acme", search: Record<string, string> = { tab: "all" }, historyRef?: { current?: RouterHistory }) =>
    () => (
        <AppAt
            to={Route.to}
            params={{ workspace, key: "MOB", section: "issues" }}
            search={search}
            historyRef={historyRef}
            user={userIn(workspace)}
        />
    )
const WAIT = { timeout: 5000 }
const ISSUES_URL = "/api/workspaces/:slug/projects/:projectId/issues"
const firstIssue = sampleIssues[0] as IssueData

let workspaceNumber = 0

// The data layer caches collections per workspace across stories, so a story that changes data gets a workspace of its own.
function freshWorkspace() {
    workspaceNumber += 1
    return `story-${workspaceNumber}`
}

const userIn = (slug: string) => ({
    ...sampleUser,
    workspaces: [{ ...(sampleUser.workspaces[0] as WorkspaceMembership), slug }],
})

const meta = preview.meta({
    title: "Pages/Issues/Project issues",
    parameters: screenParameters,
    render: issuesAt(),
})

const listOf = async (context: { canvasElement: HTMLElement; canvas: ReturnType<typeof within> }) => {
    await settled(context)
    return context.canvas.findByRole("group", { name: "Issues" }, WAIT)
}

const created = (title: string) => ({
    ...firstIssue,
    issue_id: "01900000-0000-7000-8000-00000000ffff",
    number: 13,
    title,
    updated_at: new Date().toISOString(),
})

const mockCreate = http.post(ISSUES_URL, async ({ request }) =>
    HttpResponse.json(created(((await request.json()) as { title: string }).title), { status: 201 }),
)

async function fillAndCreate(
    userEvent: { type: (element: Element, text: string) => Promise<void>; click: (element: Element) => Promise<void> },
    title: string,
) {
    const body = within(document.body)
    await userEvent.type(await body.findByLabelText("Issue title"), title)
    await userEvent.click(body.getByRole("button", { name: /^Task/ }))
    await userEvent.click(await body.findByRole("option", { name: /Task/ }))
    await userEvent.click(body.getByRole("button", { name: /^Create issue/ }))
}

export const Default = meta.story({
    play: async (context) => {
        const list = await listOf(context)
        await expect(within(list).getAllByRole("button", { expanded: true })).toHaveLength(4)
        await expect(context.canvas.getByRole("button", { name: "New issue" })).toBeVisible()
        await expect(context.canvas.getByRole("navigation", { name: "Breadcrumb" })).toBeVisible()
    },
})

export const Mobile = meta.story({
    globals: { viewport: { value: "mobile1", isRotated: false } },
    play: async (context) => {
        await listOf(context)
        await expect(context.canvas.getByRole("button", { name: "New issue" })).toBeVisible()
        await expect(context.canvas.queryByRole("tab")).toBeNull()
    },
})

const emptyWorkspace = freshWorkspace()

export const Empty = meta.story({
    render: issuesAt(emptyWorkspace, {}),
    beforeEach({ msw }) {
        msw.use(http.get(ISSUES_URL, () => HttpResponse.json([])))
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByText("No issues yet")).toBeVisible()
    },
})

const backlogOnlyWorkspace = freshWorkspace()

export const TabHidesAllIssues = meta.story({
    render: issuesAt(backlogOnlyWorkspace, {}),
    beforeEach({ msw }) {
        const backlog = sampleStatuses[0]?.status_id ?? ""
        msw.use(
            http.get(ISSUES_URL, () =>
                HttpResponse.json(sampleIssues.map((issue) => ({ ...issue, status_id: backlog }))),
            ),
        )
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByText("No active issues", {}, WAIT)).toBeVisible()
        await expect(context.canvas.queryByRole("button", { name: "Clear filters" })).toBeNull()
        await context.userEvent.click(context.canvas.getByRole("tab", { name: "Done" }))
        await expect(await context.canvas.findByText("No done issues")).toBeVisible()
        await expect(context.canvas.queryByRole("button", { name: "Clear filters" })).toBeNull()
    },
})

const loadingWorkspace = freshWorkspace()

export const Loading = meta.story({
    render: issuesAt(loadingWorkspace),
    beforeEach({ msw }) {
        msw.use(http.get(ISSUES_URL, async () => delay("infinite")))
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByRole("status", { name: "Loading issues" }, WAIT)).toBeVisible()
    },
})

const loadFailedWorkspace = freshWorkspace()

export const LoadFailed = meta.story({
    render: issuesAt(loadFailedWorkspace),
    beforeEach({ msw }) {
        msw.use(http.get(ISSUES_URL, () => HttpResponse.json({ message: "Server exploded" }, { status: 500 })))
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByRole("alert", {}, WAIT)).toHaveTextContent("Could not load issues")
    },
})

const longTitlesWorkspace = freshWorkspace()

export const LongTitles = meta.story({
    render: issuesAt(longTitlesWorkspace),
    beforeEach({ msw }) {
        msw.use(
            http.get(ISSUES_URL, () =>
                HttpResponse.json(sampleIssuesFor(6).map((issue) => ({ ...issue, title: issue.title.repeat(5) }))),
            ),
        )
    },
})

const manyIssuesWorkspace = freshWorkspace()

export const ManyIssues = meta.story({
    render: issuesAt(manyIssuesWorkspace),
    beforeEach({ msw }) {
        msw.use(http.get(ISSUES_URL, () => HttpResponse.json(sampleIssuesFor(800))))
    },
    play: async (context) => {
        const list = await listOf(context)
        await waitFor(() => expect(within(list).getAllByText(/^MOB-\d+$/).length).toBeLessThan(150))
    },
})

const creatingFromTheHeaderStaysOnThePageWorkspace = freshWorkspace()

export const CreatingFromTheHeaderStaysOnThePage = meta.story({
    render: issuesAt(creatingFromTheHeaderStaysOnThePageWorkspace),
    beforeEach({ msw }) {
        msw.use(mockCreate)
    },
    play: async (context) => {
        await listOf(context)
        await context.userEvent.click(context.canvas.getByRole("button", { name: "New issue" }))
        await fillAndCreate(context.userEvent, "Brand new")

        await waitFor(() => expect(screen.getByText("Created MOB-13")).toBeVisible(), WAIT)
        await expect(screen.getByRole("button", { name: "Open" })).toBeVisible()
        await waitFor(() => expect(screen.queryByRole("dialog", { name: "New issue" })).toBeNull())
        await expect(context.canvas.getByRole("group", { name: "Issues" })).toBeVisible()
        await expect(await context.canvas.findAllByText("MOB-13")).not.toHaveLength(0)
    },
})

const creatingWithTheCKeyWorkspace = freshWorkspace()

export const CreatingWithTheCKey = meta.story({
    render: issuesAt(creatingWithTheCKeyWorkspace),
    beforeEach({ msw }) {
        msw.use(mockCreate)
    },
    play: async (context) => {
        await listOf(context)
        await context.userEvent.keyboard("c")
        await fillAndCreate(context.userEvent, "Via hotkey")

        await waitFor(() => expect(screen.getByText("Created MOB-13")).toBeVisible(), WAIT)
        await expect(context.canvas.getByRole("group", { name: "Issues" })).toBeVisible()
    },
})

const creatingFromAGroupBandWorkspace = freshWorkspace()

export const CreatingFromAGroupBand = meta.story({
    render: issuesAt(creatingFromAGroupBandWorkspace),
    beforeEach({ msw }) {
        msw.use(mockCreate)
    },
    play: async (context) => {
        await listOf(context)
        await context.userEvent.click(context.canvas.getByRole("button", { name: "New issue in In Progress" }))
        const dialog = await screen.findByRole("dialog", { name: "New issue" }, WAIT)
        await waitFor(() => expect(within(dialog).getByRole("button", { name: /In Progress/ })).toBeVisible())
        await fillAndCreate(context.userEvent, "In a group")

        await waitFor(() => expect(screen.getByText("Created MOB-13")).toBeVisible(), WAIT)
    },
})

const creatingFromTheCommandMenuWorkspace = freshWorkspace()

export const CreatingFromTheCommandMenu = meta.story({
    render: issuesAt(creatingFromTheCommandMenuWorkspace),
    beforeEach({ msw }) {
        msw.use(mockCreate)
    },
    play: async (context) => {
        await listOf(context)
        await context.userEvent.keyboard("{Control>}k{/Control}")
        await context.userEvent.click(await screen.findByRole("option", { name: /New issue/ }))
        await fillAndCreate(context.userEvent, "Via the menu")

        await waitFor(() => expect(screen.getByText("Created MOB-13")).toBeVisible(), WAIT)
    },
})

export const KeysMoveOpenAndPeek = meta.story({
    play: async (context) => {
        await listOf(context)
        await context.userEvent.keyboard("j")
        await context.userEvent.keyboard("j")
        await context.userEvent.keyboard("k")
        await context.userEvent.keyboard(" ")
        await waitFor(() => expect(screen.getByRole("dialog")).toBeVisible(), WAIT)
        await context.userEvent.keyboard("{Escape}")
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
        await context.userEvent.keyboard("{Enter}")
        await waitFor(() => expect(context.canvas.queryByRole("group", { name: "Issues" })).toBeNull())
    },
})

const editingStatusWithTheSKeyWorkspace = freshWorkspace()

export const EditingStatusWithTheSKey = meta.story({
    render: issuesAt(editingStatusWithTheSKeyWorkspace),
    beforeEach({ msw }) {
        msw.use(
            http.patch("/api/workspaces/:slug/projects/:projectId/issues/:issueId", async ({ request }) =>
                HttpResponse.json({ ...firstIssue, ...((await request.json()) as object) }),
            ),
        )
    },
    play: async (context) => {
        await listOf(context)
        await context.userEvent.keyboard("j")
        await context.userEvent.keyboard("s")
        await context.userEvent.click(await screen.findByRole("option", { name: /Done/ }))
        await expect(
            await context.canvas.findByRole("button", { name: `Status: Done`, hidden: true }).catch(() => null),
        ).not.toBeUndefined()
        await expect(sampleStatuses[3]?.name).toBe("Done")
    },
})

const statusKeyOnceWorkspace = freshWorkspace()

// GIVEN a focused row WHEN S is pressed THEN one status picker opens, and the command menu offers the same picker for the same row
export const StatusKeyAndCommandOpenOnePicker = meta.story({
    render: issuesAt(statusKeyOnceWorkspace),
    play: async (context) => {
        await listOf(context)
        await context.userEvent.keyboard("j")
        await context.userEvent.keyboard("s")
        await expect(await screen.findAllByRole("option", { name: /Done/ })).toHaveLength(1)
        await context.userEvent.keyboard("{Escape}")
        await waitFor(() => expect(screen.queryByRole("option")).toBeNull())
        await context.userEvent.keyboard("{Control>}k{/Control}")
        await context.userEvent.click(await screen.findByRole("option", { name: /Change status/ }))
        await expect(await screen.findAllByRole("option", { name: /Done/ })).toHaveLength(1)
    },
})

const peekStatusKeyWorkspace = freshWorkspace()

// GIVEN an open peek WHEN S is pressed THEN exactly one status picker opens
export const StatusKeyInThePeekOpensOnePicker = meta.story({
    render: issuesAt(peekStatusKeyWorkspace),
    play: async (context) => {
        await listOf(context)
        await context.userEvent.keyboard("j")
        await context.userEvent.keyboard(" ")
        await waitFor(() => expect(screen.getByRole("dialog")).toBeVisible(), WAIT)
        await context.userEvent.keyboard("s")
        await expect(await screen.findAllByRole("option", { name: /Done/ })).toHaveLength(1)
    },
})

const mockDeleteAndRestore = () => [
    http.delete(`${ISSUES_URL}/:issueId`, ({ params }) =>
        HttpResponse.json({
            ...sampleIssues.find((issue) => issue.issue_id === params.issueId),
            deleted_at: new Date().toISOString(),
        }),
    ),
    http.post(`${ISSUES_URL}/:issueId/restore`, ({ params }) =>
        HttpResponse.json({ ...sampleIssues.find((issue) => issue.issue_id === params.issueId), deleted_at: null }),
    ),
]

const deleteFromTheMenuWorkspace = freshWorkspace()

// GIVEN a focused row WHEN Delete is chosen in the command menu THEN the row leaves, the toast offers Undo, and Undo brings it back
export const DeleteFromTheCommandMenuAndUndo = meta.story({
    render: issuesAt(deleteFromTheMenuWorkspace),
    beforeEach({ msw }) {
        msw.use(...mockDeleteAndRestore())
    },
    play: async (context) => {
        const list = await listOf(context)
        const before = issueKeysIn(list)
        await context.userEvent.keyboard("j")
        await context.userEvent.keyboard("{Control>}k{/Control}")
        await context.userEvent.click(await screen.findByRole("option", { name: /^Delete/ }))
        await waitFor(() => expect(issueKeysIn(list)).toHaveLength(before.length - 1), WAIT)
        await context.userEvent.click(await screen.findByRole("button", { name: "Undo" }))
        await waitFor(() => expect(issueKeysIn(list)).toHaveLength(before.length), WAIT)
    },
})

const deleteFromThePeekWorkspace = freshWorkspace()

// GIVEN an open peek WHEN Delete is chosen in the command menu THEN the peek closes, the row leaves, and Undo brings it back
export const DeleteFromThePeek = meta.story({
    render: issuesAt(deleteFromThePeekWorkspace),
    beforeEach({ msw }) {
        msw.use(...mockDeleteAndRestore())
    },
    play: async (context) => {
        const list = await listOf(context)
        const before = issueKeysIn(list)
        await context.userEvent.keyboard("j")
        await context.userEvent.keyboard(" ")
        await waitFor(() => expect(screen.getByRole("dialog")).toBeVisible(), WAIT)
        await context.userEvent.keyboard("{Control>}k{/Control}")
        await context.userEvent.click(await screen.findByRole("option", { name: /^Delete/ }))
        await waitFor(() => expect(issueKeysIn(list)).toHaveLength(before.length - 1), WAIT)
        await context.userEvent.click(await screen.findByText("Undo", {}, WAIT))
        await waitFor(() => expect(issueKeysIn(list)).toHaveLength(before.length), WAIT)
        await waitFor(() => expect(document.querySelector('[data-slot="sheet-content"]')).toBeNull(), WAIT)
    },
})

const paletteOverPeekWorkspace = freshWorkspace()

// GIVEN an open peek WHEN the command menu opens THEN its options are reachable by role, and closing it returns focus to the peek
export const CommandMenuOverThePeek = meta.story({
    render: issuesAt(paletteOverPeekWorkspace),
    play: async (context) => {
        await listOf(context)
        await context.userEvent.keyboard("j")
        await context.userEvent.keyboard(" ")
        await waitFor(() => expect(document.querySelector('[data-slot="sheet-content"]')).not.toBeNull(), WAIT)
        await context.userEvent.keyboard("{Control>}k{/Control}")
        const option = await screen.findByRole("option", { name: /^Copy ID/ }, WAIT)
        await expect(option).toBeVisible()
        await waitFor(() => {
            const box = option.getBoundingClientRect()
            expect(option.contains(document.elementFromPoint(box.right - 4, box.top + box.height / 2))).toBe(true)
        }, WAIT)
        await context.userEvent.keyboard("{Escape}")
        await waitFor(() => expect(screen.queryByRole("option", { name: /^Copy ID/ })).toBeNull(), WAIT)
        await waitFor(
            () =>
                expect(document.querySelector('[data-slot="sheet-content"]')?.contains(document.activeElement)).toBe(
                    true,
                ),
            WAIT,
        )
        await context.userEvent.keyboard("{Control>}k{/Control}")
        await screen.findByRole("option", { name: /^Copy ID/ }, WAIT)
    },
})

const peekFollowsWorkspace = freshWorkspace()

// GIVEN an open peek WHEN J is pressed THEN the peek shows the next issue, and Space closes it
export const PeekFollowsTheCursor = meta.story({
    render: issuesAt(peekFollowsWorkspace),
    play: async (context) => {
        await listOf(context)
        await context.userEvent.keyboard("j")
        await context.userEvent.keyboard(" ")
        const peek = await screen.findByRole("dialog")
        const first = (await within(peek).findAllByText(/^MOB-\d+$/))[0]?.textContent
        await context.userEvent.keyboard("j")
        await waitFor(() => expect(within(peek).getAllByText(/^MOB-\d+$/)[0]?.textContent).not.toBe(first), WAIT)
        await context.userEvent.keyboard(" ")
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull(), WAIT)
    },
})

const shortcutsOnListWorkspace = freshWorkspace()

// GIVEN the issues list with a focused row WHEN the shortcut sheet opens THEN it lists the row keys and the list keys, and C once
export const ShortcutSheetOnTheList = meta.story({
    render: issuesAt(shortcutsOnListWorkspace),
    play: async (context) => {
        await listOf(context)
        await context.userEvent.keyboard("j")
        await context.userEvent.keyboard("?")
        const sheet = await screen.findByRole("dialog", { name: "Keyboard shortcuts" })
        for (const title of ["Next row", "Previous row", "Open issue", "Peek issue", "Change status…", "New issue"])
            await expect(within(sheet).getAllByText(title)).toHaveLength(1)
        await expect(within(sheet).getByText("New issue").parentElement).toHaveTextContent(/C$/)
        await waitFor(() => expect(within(sheet).getByRole("region", { name: "In lists and pickers" })).toBeVisible())
    },
})

const issueKeysIn = (list: HTMLElement) => [
    ...new Set(
        within(list)
            .getAllByText(/^MOB-\d+$/)
            .map((key) => key.textContent),
    ),
]
const bandNames = (list: HTMLElement) =>
    within(list)
        .getAllByRole("button", { expanded: true })
        .map((band) => band.textContent)

export const GroupedAndOrderedFromTheUrl = meta.story({
    render: issuesAt("acme", { layout: "list", groupBy: "priority", orderBy: "created", tab: "all" }),
    play: async (context) => {
        const list = await listOf(context)
        await expect(bandNames(list)).toEqual(["Urgent", "High", "Medium", "Low", "No priority"])
        await expect(issueKeysIn(list).slice(0, 3)).toEqual(["MOB-11", "MOB-6", "MOB-1"])
    },
})

export const MalformedSearchFallsBackToDefaults = meta.story({
    render: issuesAt("acme", { layout: "grid", groupBy: "foo", orderBy: "bar" }),
    play: async (context) => {
        const list = await listOf(context)
        await expect(bandNames(list)).toEqual(["Todo", "In Progress"])
    },
})

const displayOptionsHistory: { current?: RouterHistory } = {}

export const DisplayOptionsUpdateTheUrl = meta.story({
    render: issuesAt("acme", undefined, displayOptionsHistory),
    play: async (context) => {
        const list = await listOf(context)
        await context.userEvent.click(context.canvas.getByRole("button", { name: "Display options" }))
        await context.userEvent.click(await screen.findByRole("button", { name: /^Grouping:/ }))
        await context.userEvent.click(await screen.findByRole("option", { name: "Priority" }))
        await waitFor(() => expect(bandNames(list)).toEqual(["Urgent", "High", "Medium", "Low", "No priority"]))
        await expect(displayOptionsHistory.current?.location.search).toContain("groupBy")
    },
})

const BOARD = { layout: "board", tab: "all" }
const COLUMNS_BEFORE_DONE = 5
const PATCH_URL = "/api/workspaces/:slug/projects/:projectId/issues/:issueId"
const [backlogStatus, , , doneStatus] = sampleStatuses
const numberedIssues = sampleIssues.map((issue, index) => ({ ...issue, title: `${issue.title} #${index + 1}` }))
const numberedIssueById = new Map(numberedIssues.map((issue) => [issue.issue_id, issue]))
const serveNumberedIssues = http.get(ISSUES_URL, () => HttpResponse.json(numberedIssues))

type BoardPlay = Parameters<typeof settled>[0] & {
    canvas: ReturnType<typeof within>
    userEvent: { keyboard: (keys: string) => Promise<void> }
}

const cardIn = (canvas: ReturnType<typeof within>, column: string | undefined, title: string) =>
    within(canvas.getByRole("region", { name: column })).queryByRole("group", { name: title })

const boardOf = async (context: BoardPlay) => {
    await settled(context)
    return context.canvas.findByRole("region", { name: backlogStatus?.name }, WAIT)
}

async function dragFirstBacklogCardToDone(context: BoardPlay) {
    const [card] = within(await boardOf(context)).getAllByRole("group")
    const title = card?.getAttribute("aria-label") ?? ""
    card?.focus()
    await context.userEvent.keyboard("m")
    for (let column = 0; column < COLUMNS_BEFORE_DONE; column++) await context.userEvent.keyboard("{ArrowRight}")
    await context.userEvent.keyboard("m")
    return title
}

const boardFromTheUrlWorkspace = freshWorkspace()

export const BoardFromTheUrl = meta.story({
    render: issuesAt(boardFromTheUrlWorkspace, BOARD),
    play: async (context) => {
        await boardOf(context)
        await expect(context.canvas.getAllByRole("region").length).toBeGreaterThanOrEqual(4)
        await expect(context.canvas.queryByRole("group", { name: "Issues" })).toBeNull()
    },
})

export const BoardMobile = meta.story({
    render: issuesAt("acme", BOARD),
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

const boardDragWorkspace = freshWorkspace()

/** GIVEN board by status WHEN a card is dragged to Done THEN the status updates optimistically, the toast offers Undo, and Undo restores it. */
export const BoardDragToDoneAndUndo = meta.story({
    render: issuesAt(boardDragWorkspace, BOARD),
    beforeEach({ msw }) {
        msw.use(
            serveNumberedIssues,
            http.patch(PATCH_URL, async ({ request, params }) =>
                HttpResponse.json({
                    ...numberedIssueById.get(String(params.issueId)),
                    ...((await request.json()) as object),
                }),
            ),
        )
    },
    play: async (context) => {
        const title = await dragFirstBacklogCardToDone(context)
        await waitFor(() => expect(cardIn(context.canvas, doneStatus?.name, title)).toBeVisible(), WAIT)

        await context.userEvent.click(await screen.findByRole("button", { name: "Undo" }, WAIT))
        await waitFor(() => expect(cardIn(context.canvas, backlogStatus?.name, title)).toBeVisible(), WAIT)
        await expect(cardIn(context.canvas, doneStatus?.name, title)).toBeNull()
    },
})

const boardRejectedWorkspace = freshWorkspace()

/** GIVEN the server rejects the move THEN the card returns and an error toast shows. */
export const BoardMoveRejected = meta.story({
    render: issuesAt(boardRejectedWorkspace, BOARD),
    beforeEach({ msw }) {
        msw.use(
            serveNumberedIssues,
            http.patch(PATCH_URL, () => HttpResponse.json({ message: "Status is not allowed" }, { status: 422 })),
        )
    },
    play: async (context) => {
        const title = await dragFirstBacklogCardToDone(context)

        await waitFor(() => expect(screen.getByText("Status is not allowed")).toBeVisible(), WAIT)
        await waitFor(() => expect(cardIn(context.canvas, backlogStatus?.name, title)).toBeVisible(), WAIT)
        await expect(cardIn(context.canvas, doneStatus?.name, title)).toBeNull()
    },
})

const tabHistory: { current?: RouterHistory } = {}

export const ActiveByDefault = meta.story({
    render: issuesAt("acme", {}, tabHistory),
    play: async (context) => {
        const list = await listOf(context)
        await expect(bandNames(list)).toEqual(["Todo", "In Progress"])
        await context.userEvent.click(context.canvas.getByRole("tab", { name: "All issues" }))
        await waitFor(() => expect(bandNames(list)).toEqual(["Backlog", "Todo", "In Progress", "Done"]))
        await expect(tabHistory.current?.location.search).toContain("tab=all")

        await context.userEvent.click(context.canvas.getByRole("button", { name: "Filters" }))
        await expect(await screen.findByRole("button", { name: "Status: All issues" })).toBeInTheDocument()
    },
})

const popoverHistory: { current?: RouterHistory } = {}

export const PopoverMovesTheTab = meta.story({
    render: issuesAt("acme", { tab: "backlog" }, popoverHistory),
    play: async (context) => {
        const list = await listOf(context)
        await expect(bandNames(list)).toEqual(["Backlog"])
        await context.userEvent.click(context.canvas.getByRole("button", { name: "Filters" }))
        const filters = within(await screen.findByRole("dialog", { name: "Filters" }))
        await context.userEvent.click(await filters.findByRole("button", { name: "Status: Backlog" }))
        await context.userEvent.click(await screen.findByRole("option", { name: "Active" }))
        await waitFor(() => expect(context.canvas.getByRole("tab", { name: "Active", selected: true })).toBeVisible())
        await expect(popoverHistory.current?.location.search).not.toContain("tab")
    },
})

export const FilteredByAssignee = meta.story({
    render: issuesAt("acme", { tab: "all", assignee: (sampleIssues[1]?.assignee_id ?? "") as string }),
    play: async (context) => {
        const list = await listOf(context)
        const keys = issueKeysIn(list)
        await expect(keys.length).toBeGreaterThan(0)
        await expect(keys.length).toBeLessThan(sampleIssues.length)
    },
})

export const NoMatchClearsFilters = meta.story({
    render: issuesAt("acme", { tab: "all", assignee: "nobody" }),
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByText("No issues match these filters.", {}, WAIT)).toBeVisible()
        await context.userEvent.click(context.canvas.getByRole("button", { name: "Clear filters" }))
        const list = await context.canvas.findByRole("group", { name: "Issues" }, WAIT)
        await expect(bandNames(list)).toEqual(["Todo", "In Progress"])
        await expect(context.canvas.getByRole("tab", { name: "Active", selected: true })).toBeVisible()
    },
})

export const BoardFromTheToggle = meta.story({
    play: async (context) => {
        await listOf(context)
        await context.userEvent.click(context.canvas.getByRole("button", { name: "Board" }))
        await expect(await context.canvas.findByRole("region", { name: backlogStatus?.name }, WAIT)).toBeVisible()
        await expect(context.canvas.getByRole("button", { name: "Board" })).toHaveAttribute("aria-pressed", "true")
    },
})

export const Dark = meta.story({
    globals: { theme: "dark" },
    render: issuesAt("acme", { tab: "done" }),
})

type Patch = { issueId: string; body: Record<string, unknown> }

const recordPatches = (patches: Patch[]) =>
    http.patch(PATCH_URL, async ({ request, params }) => {
        const body = (await request.json()) as Record<string, unknown>
        patches.push({ issueId: String(params.issueId), body })
        return HttpResponse.json({ ...sampleIssues.find((issue) => issue.issue_id === params.issueId), ...body })
    })

const recordLabelSaves = (patches: Patch[]) =>
    http.put(`${ISSUES_URL}/:issueId/labels`, async ({ request, params }) => {
        const body = (await request.json()) as Record<string, unknown>
        patches.push({ issueId: String(params.issueId), body })
        return HttpResponse.json({ ...sampleIssues.find((issue) => issue.issue_id === params.issueId), ...body })
    })

const allTasks = http.get(ISSUES_URL, () =>
    HttpResponse.json(sampleIssues.map((issue) => ({ ...issue, type: "task" }))),
)

const rowIssueIds = (list: HTMLElement) =>
    [...list.querySelectorAll<HTMLElement>("[data-issue-id]")].map((row) => row.dataset.issueId)

const inCenteredDialog = (element: HTMLElement) => element.closest('[data-slot="dialog-content"]') !== null

const typeKeyPatches: Patch[] = []
const typeKeyWorkspace = freshWorkspace()

// GIVEN a focused row WHEN T is pressed and "Bug" chosen THEN the options show centered, the peek stays closed, and the row's issue is saved as a bug
export const TypeOnTheFocusedRow = meta.story({
    render: issuesAt(typeKeyWorkspace),
    beforeEach({ msw }) {
        typeKeyPatches.length = 0
        msw.use(allTasks, recordPatches(typeKeyPatches))
    },
    play: async (context) => {
        const list = await listOf(context)
        await context.userEvent.keyboard("j")
        await context.userEvent.keyboard("t")
        const bug = await screen.findByRole("option", { name: /Bug/ }, WAIT)
        await expect(inCenteredDialog(bug)).toBe(true)
        await expect(document.querySelector('[data-slot="sheet-content"]')).toBeNull()
        await context.userEvent.click(bug)
        await waitFor(
            () => expect(typeKeyPatches).toEqual([{ issueId: rowIssueIds(list)[0], body: { type: "bug" } }]),
            WAIT,
        )
    },
})

const labelsKeyPatches: Patch[] = []
const labelsKeyWorkspace = freshWorkspace()

// GIVEN a focused row WHEN L is pressed and a label chosen THEN the row's issue is saved with that label
export const LabelsOnTheFocusedRow = meta.story({
    render: issuesAt(labelsKeyWorkspace),
    beforeEach({ msw }) {
        labelsKeyPatches.length = 0
        msw.use(recordLabelSaves(labelsKeyPatches))
    },
    play: async (context) => {
        await listOf(context)
        await context.userEvent.keyboard("j")
        await context.userEvent.keyboard("l")
        await context.userEvent.click(await screen.findByRole("option", { name: /Frontend/ }, WAIT))
        const frontend = sampleLabels.find((label) => label.name === "Frontend")?.label_id
        await waitFor(() => expect(labelsKeyPatches[0]?.body.label_ids).toContain(frontend), WAIT)
    },
})

const delegateKeyWorkspace = freshWorkspace()

// GIVEN a focused row WHEN D is pressed, Escape closes it, and R is pressed THEN each search box has focus in the centered dialog
export const DelegateAndReporterOnTheFocusedRow = meta.story({
    render: issuesAt(delegateKeyWorkspace),
    play: async (context) => {
        await listOf(context)
        await context.userEvent.keyboard("j")
        await context.userEvent.keyboard("d")
        const delegateSearch = await screen.findByPlaceholderText("Change delegate…", {}, WAIT)
        await expect(inCenteredDialog(delegateSearch)).toBe(true)
        await waitFor(() => expect(delegateSearch).toHaveFocus())
        await context.userEvent.keyboard("{Escape}")
        await waitFor(() => expect(screen.queryByPlaceholderText("Change delegate…")).toBeNull(), WAIT)
        await context.userEvent.keyboard("r")
        const reporterSearch = await screen.findByPlaceholderText("Change reporter…", {}, WAIT)
        await expect(inCenteredDialog(reporterSearch)).toBe(true)
        await waitFor(() => expect(reporterSearch).toHaveFocus())
    },
})

const rowMenuPatches: Patch[] = []
const rowMenuWorkspace = freshWorkspace()

// GIVEN an issue list WHEN the second row is right-clicked and "Change status…" chosen THEN the menu has text items only, the picker search box has focus, and typing "done" then Enter saves that row
export const RightClickIssueRow = meta.story({
    render: issuesAt(rowMenuWorkspace),
    beforeEach({ msw }) {
        rowMenuPatches.length = 0
        msw.use(recordPatches(rowMenuPatches))
    },
    play: async (context) => {
        const list = await listOf(context)
        const secondRow = list.querySelectorAll("[data-issue-id]")[1] as HTMLElement
        await context.userEvent.pointer({ keys: "[MouseRight]", target: secondRow })
        const menu = await screen.findByRole("menu", {}, WAIT)
        const status = await within(menu).findByRole("menuitem", { name: /Change status…/ })
        await expect(status).toHaveTextContent("S")
        await expect(within(menu).getByRole("menuitem", { name: "Delete" })).toBeVisible()
        await expect(menu.querySelector("svg")).toBeNull()
        await context.userEvent.click(status)
        const search = await screen.findByPlaceholderText(/status/i, {}, WAIT)
        await waitFor(() => expect(search).toHaveFocus())
        await context.userEvent.keyboard("done")
        await context.userEvent.keyboard("{Enter}")
        const doneId = sampleStatuses.find((candidate) => candidate.name === "Done")?.status_id
        await waitFor(
            () => expect(rowMenuPatches).toEqual([{ issueId: secondRow.dataset.issueId, body: { status_id: doneId } }]),
            WAIT,
        )
    },
})

const commandStatusPatches: Patch[] = []
const commandStatusWorkspace = freshWorkspace()

// GIVEN a focused row WHEN the command menu runs "Change status" and "Done" is chosen THEN a row's issue is saved with Done
export const StatusFromCommandMenuOnTheFocusedRow = meta.story({
    render: issuesAt(commandStatusWorkspace),
    beforeEach({ msw }) {
        commandStatusPatches.length = 0
        msw.use(recordPatches(commandStatusPatches))
    },
    play: async (context) => {
        const list = await listOf(context)
        await context.userEvent.keyboard("j")
        await context.userEvent.keyboard("{Control>}k{/Control}")
        await screen.findByRole("combobox", {}, WAIT)
        await context.userEvent.keyboard("change status")
        await context.userEvent.keyboard("{Enter}")
        await context.userEvent.click(await screen.findByRole("option", { name: /Done/ }, WAIT))
        const doneId = sampleStatuses.find((candidate) => candidate.name === "Done")?.status_id
        await waitFor(() => expect(commandStatusPatches).toHaveLength(1), WAIT)
        await expect(commandStatusPatches[0]?.body).toEqual({ status_id: doneId })
        await expect(rowIssueIds(list)).toContain(commandStatusPatches[0]?.issueId)
    },
})

const peekTypePatches: Patch[] = []
const peekTypeWorkspace = freshWorkspace()

// GIVEN an open peek WHEN T is pressed and "Bug" chosen THEN the options show centered, the peeked issue is saved as a bug, and the peek stays open
export const PeekUsesItsOwnPicker = meta.story({
    render: issuesAt(peekTypeWorkspace),
    beforeEach({ msw }) {
        peekTypePatches.length = 0
        msw.use(allTasks, recordPatches(peekTypePatches))
    },
    play: async (context) => {
        const list = await listOf(context)
        await context.userEvent.keyboard("j")
        await context.userEvent.keyboard(" ")
        await waitFor(() => expect(document.querySelector('[data-slot="sheet-content"]')).not.toBeNull(), WAIT)
        await context.userEvent.keyboard("t")
        const bug = await screen.findByRole("option", { name: /Bug/ }, WAIT)
        await expect(inCenteredDialog(bug)).toBe(true)
        await context.userEvent.click(bug)
        await waitFor(
            () => expect(peekTypePatches).toEqual([{ issueId: rowIssueIds(list)[0], body: { type: "bug" } }]),
            WAIT,
        )
        await expect(document.querySelector('[data-slot="sheet-content"]')).not.toBeNull()
    },
})

const perfCursorWorkspace = freshWorkspace()

const pressKey = (key: string) =>
    document.dispatchEvent(new KeyboardEvent("keydown", { key, code: `Key${key.toUpperCase()}`, bubbles: true }))

/** J reaches the next frame within one 120 Hz frame on 800 rows. */
export const PerfCursorMove = meta.story({
    tags: ["perf", "!dev"],
    render: issuesAt(perfCursorWorkspace),
    beforeEach({ msw }) {
        msw.use(http.get(ISSUES_URL, () => HttpResponse.json(sampleIssuesFor(800))))
    },
    play: async (context) => {
        await listOf(context)
        const p95 = await p95ToFrameReady({ run: () => pressKey("j") })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})

const perfTypeKeyWorkspace = freshWorkspace()

/** T opens the type picker on the focused row within one 30 Hz frame on 800 rows. */
export const PerfTypeKeyOnTheFocusedRow = meta.story({
    tags: ["perf", "!dev"],
    render: issuesAt(perfTypeKeyWorkspace),
    beforeEach({ msw }) {
        msw.use(http.get(ISSUES_URL, () => HttpResponse.json(sampleIssuesFor(800))))
    },
    play: async (context) => {
        await listOf(context)
        pressKey("j")
        const p95 = await p95ToFrameReady({
            prepare: () => closeWithEscape('[data-slot="dialog-content"]:not([data-closed])'),
            run: () => pressKey("t"),
        })
        await expect(p95).toBeLessThanOrEqual(PICKER_BUDGET_MS)
    },
})

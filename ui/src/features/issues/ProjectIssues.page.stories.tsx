import type { RouterHistory } from "@tanstack/react-router"
import { delay, HttpResponse, http } from "msw"
import type { WorkspaceMembership } from "@/auth/queries"
import { Route } from "@/routes/$workspace/projects.$key.$section"
import { sampleIssues, sampleIssuesFor, sampleReleasedIssues, sampleStatuses, sampleUser } from "@/test/sample-data"
import { AppAt, screen as screenParameters } from "@/test/screen-story"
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

export const Default = meta.story({})

export const Mobile = meta.story({
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

const emptyWorkspace = freshWorkspace()

export const Empty = meta.story({
    render: issuesAt(emptyWorkspace, {}),
    beforeEach({ msw }) {
        msw.use(http.get(ISSUES_URL, () => HttpResponse.json([])))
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
})

const loadingWorkspace = freshWorkspace()

export const Loading = meta.story({
    render: issuesAt(loadingWorkspace),
    beforeEach({ msw }) {
        msw.use(http.get(ISSUES_URL, async () => delay("infinite")))
    },
})

const loadFailedWorkspace = freshWorkspace()

export const LoadFailed = meta.story({
    render: issuesAt(loadFailedWorkspace),
    beforeEach({ msw }) {
        msw.use(http.get(ISSUES_URL, () => HttpResponse.json({ message: "Server exploded" }, { status: 500 })))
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
})

export const ScrollBackMobile = meta.story({
    ...ManyIssues.input,
    render: issuesAt(freshWorkspace()),
    globals: Mobile.input.globals,
})

const creatingFromTheHeaderStaysOnThePageWorkspace = freshWorkspace()

export const CreatingFromTheHeaderStaysOnThePage = meta.story({
    render: issuesAt(creatingFromTheHeaderStaysOnThePageWorkspace),
    beforeEach({ msw }) {
        msw.use(mockCreate)
    },
})

const creatingWithTheCKeyWorkspace = freshWorkspace()

export const CreatingWithTheCKey = meta.story({
    render: issuesAt(creatingWithTheCKeyWorkspace),
    beforeEach({ msw }) {
        msw.use(mockCreate)
    },
})

const creatingFromAGroupBandWorkspace = freshWorkspace()

export const CreatingFromAGroupBand = meta.story({
    render: issuesAt(creatingFromAGroupBandWorkspace),
    beforeEach({ msw }) {
        msw.use(mockCreate)
    },
})

const creatingFromTheCommandMenuWorkspace = freshWorkspace()

export const CreatingFromTheCommandMenu = meta.story({
    render: issuesAt(creatingFromTheCommandMenuWorkspace),
    beforeEach({ msw }) {
        msw.use(mockCreate)
    },
})

export const KeysMoveOpenAndPeek = meta.story({})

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
})

const statusKeyOnceWorkspace = freshWorkspace()

// GIVEN a focused row WHEN S is pressed THEN one status picker opens, and the command menu offers the same picker for the same row
export const StatusKeyAndCommandOpenOnePicker = meta.story({
    render: issuesAt(statusKeyOnceWorkspace),
})

const peekStatusKeyWorkspace = freshWorkspace()

// GIVEN an open peek WHEN S is pressed THEN exactly one status picker opens
export const StatusKeyInThePeekOpensOnePicker = meta.story({
    render: issuesAt(peekStatusKeyWorkspace),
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
})

const deleteFromThePeekWorkspace = freshWorkspace()

// GIVEN an open peek WHEN Delete is chosen in the command menu THEN the peek closes, the row leaves, and Undo brings it back
export const DeleteFromThePeek = meta.story({
    render: issuesAt(deleteFromThePeekWorkspace),
    beforeEach({ msw }) {
        msw.use(...mockDeleteAndRestore())
    },
})

const paletteOverPeekWorkspace = freshWorkspace()

// GIVEN an open peek WHEN the command menu opens THEN its options are reachable by role, and closing it returns focus to the peek
export const CommandMenuOverThePeek = meta.story({
    render: issuesAt(paletteOverPeekWorkspace),
})

const peekFollowsWorkspace = freshWorkspace()

// GIVEN an open peek WHEN J is pressed THEN the peek shows the next issue, and Space closes it
export const PeekFollowsTheCursor = meta.story({
    render: issuesAt(peekFollowsWorkspace),
})

const shortcutsOnListWorkspace = freshWorkspace()

// GIVEN the issues list with a focused row WHEN the shortcut sheet opens THEN it lists the row keys and the list keys, and C once
export const ShortcutSheetOnTheList = meta.story({
    render: issuesAt(shortcutsOnListWorkspace),
})

export const GroupedAndOrderedFromTheUrl = meta.story({
    render: issuesAt("acme", { layout: "list", groupBy: "priority", orderBy: "created", tab: "all" }),
})

export const MalformedSearchFallsBackToDefaults = meta.story({
    render: issuesAt("acme", { layout: "grid", groupBy: "foo", orderBy: "bar" }),
})

const displayOptionsHistory: { current?: RouterHistory } = {}

export const DisplayOptionsUpdateTheUrl = meta.story({
    render: issuesAt("acme", undefined, displayOptionsHistory),
})

const BOARD = { layout: "board", tab: "all" }
const PATCH_URL = "/api/workspaces/:slug/projects/:projectId/issues/:issueId"
const numberedIssues = sampleIssues.map((issue, index) => ({ ...issue, title: `${issue.title} #${index + 1}` }))
const numberedIssueById = new Map(numberedIssues.map((issue) => [issue.issue_id, issue]))
const serveNumberedIssues = http.get(ISSUES_URL, () => HttpResponse.json(numberedIssues))

const boardFromTheUrlWorkspace = freshWorkspace()

export const BoardFromTheUrl = meta.story({
    render: issuesAt(boardFromTheUrlWorkspace, BOARD),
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
})

const tabHistory: { current?: RouterHistory } = {}

export const ActiveByDefault = meta.story({
    render: issuesAt("acme", {}, tabHistory),
})

const popoverHistory: { current?: RouterHistory } = {}

export const PopoverMovesTheTab = meta.story({
    render: issuesAt("acme", { tab: "backlog" }, popoverHistory),
})

export const FilteredByAssignee = meta.story({
    render: issuesAt("acme", { tab: "all", assignee: (sampleIssues[1]?.assignee_id ?? "") as string }),
})

export const NoMatchClearsFilters = meta.story({
    render: issuesAt("acme", { tab: "all", assignee: "nobody" }),
})

export const BoardFromTheToggle = meta.story({})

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

const typeKeyPatches: Patch[] = []
const typeKeyWorkspace = freshWorkspace()

// GIVEN a focused row WHEN T is pressed and "Bug" chosen THEN the options show centered, the peek stays closed, and the row's issue is saved as a bug
export const TypeOnTheFocusedRow = meta.story({
    render: issuesAt(typeKeyWorkspace),
    beforeEach({ msw }) {
        typeKeyPatches.length = 0
        msw.use(allTasks, recordPatches(typeKeyPatches))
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
})

const delegateKeyWorkspace = freshWorkspace()

// GIVEN a focused row WHEN D is pressed, Escape closes it, and R is pressed THEN each search box has focus in the centered dialog
export const DelegateAndReporterOnTheFocusedRow = meta.story({
    render: issuesAt(delegateKeyWorkspace),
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
})

const perfCursorWorkspace = freshWorkspace()

/** J reaches the next frame within one 120 Hz frame on 800 rows. */
export const PerfCursorMove = meta.story({
    tags: ["perf", "!dev"],
    render: issuesAt(perfCursorWorkspace),
    beforeEach({ msw }) {
        msw.use(http.get(ISSUES_URL, () => HttpResponse.json(sampleIssuesFor(800))))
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
})

const releasedWorkspace = freshWorkspace()

export const GroupedByRelease = meta.story({
    render: issuesAt(releasedWorkspace, { tab: "all", groupBy: "release" }),
    beforeEach({ msw }) {
        msw.use(http.get(ISSUES_URL, () => HttpResponse.json(sampleReleasedIssues)))
    },
})

const noReleaseMatchWorkspace = freshWorkspace()

export const NoMatchForRelease = meta.story({
    render: issuesAt(noReleaseMatchWorkspace, { tab: "all", release: "r2" }),
})

const trashedIssues = sampleIssuesFor(6).map((issue, index) => ({
    ...issue,
    deleted_at: `2026-12-${30 - index * 4}T10:00:00Z`,
}))

const trashAt = (rows: readonly IssueData[]) =>
    http.get(ISSUES_URL, ({ request }) =>
        HttpResponse.json(new URL(request.url).searchParams.get("trashed") === "only" ? rows : sampleIssues),
    )

export const Trashed = meta.story({
    render: issuesAt(freshWorkspace(), { tab: "trashed" }),
    beforeEach: ({ msw }) => msw.use(trashAt(trashedIssues)),
})

export const TrashEmpty = meta.story({
    render: issuesAt(freshWorkspace(), { tab: "trashed" }),
    beforeEach: ({ msw }) => msw.use(trashAt([])),
})

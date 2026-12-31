import { delay, HttpResponse, http } from "msw"
import { fn } from "storybook/test"
import type { WorkspaceMembership } from "@/auth/queries"
import { Route } from "@/routes/$workspace/projects.$key.epics.$epic_id"
import { sampleIssues, sampleUser } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import { EpicPage } from "./EpicPage"
import { sampleEpicActivity, sampleEpicComments } from "./epic-feed-sample"
import { noCounts, sampleEpic } from "./epics-sample"

const EPICS_URL = "/api/workspaces/:slug/projects/:projectId/epics"
const EPIC_URL = `${EPICS_URL}/:epicId`
const EPIC_ISSUE_COUNT = 4

let workspaceNumber = 0

// The data layer caches collections per workspace across stories, so each story gets a workspace of its own.
const epicPage = (epic_id = "e1", search?: Record<string, string>) => {
    workspaceNumber += 1
    const slug = `story-epic-${workspaceNumber}`
    const user = { ...sampleUser, workspaces: [{ ...(sampleUser.workspaces[0] as WorkspaceMembership), slug }] }
    return () => <AppAt to={Route.to} params={{ workspace: slug, key: "MOB", epic_id }} search={search} user={user} />
}

const epic = sampleEpic({
    epic_id: "e1",
    title: "Offline sync",
    description: "Cache the last 7 days of issues so the app works on a plane.",
    hue: "teal",
    lead_id: sampleUser.user_id,
    counted_issues: EPIC_ISSUE_COUNT,
    completed_issues: 1,
    category_counts: { ...noCounts, backlog: 1, unstarted: 1, started: 1, completed: 1 },
})
const issuesInEpic = (ids: readonly number[]) =>
    sampleIssues.map((issue, index) => ({ ...issue, epic_id: ids.includes(index) ? "e1" : null }))
const epicPages = [
    {
        page_id: "01900000-0000-7000-8000-000000000001",
        project_id: null,
        home: "wiki",
        parent_id: null,
        sort_order: 1,
        title: "Release checklist",
        icon: "📦",
        version: 1,
        author_id: sampleUser.user_id,
        created_at: "2026-12-01T09:00:00Z",
        updated_at: "2026-12-02T09:00:00Z",
        deleted_at: null,
    },
]
const mockEpics = (epics = [epic], issues = issuesInEpic([0, 1, 2, 3])) =>
    [
        http.get(`${EPIC_URL}/pages`, () => HttpResponse.json(epicPages)),
        http.get(EPICS_URL, () => HttpResponse.json(epics)),
        http.get("/api/workspaces/:slug/projects/:projectId/issues", () => HttpResponse.json(issues)),
    ] as const

const meta = preview.meta({
    title: "Pages/Epics/Epic",
    component: EpicPage,
    args: {
        workspace: "acme",
        projectKey: "MOB",
        epic_id: "e1",
        viewer: { user_id: sampleUser.user_id, role: "owner" },
        search: {},
        onSearchChange: fn(),
    },
    parameters: screen,
    render: epicPage(),
})

export const Loaded = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockEpics())
    },
})

export const ActivityTab = meta.story({
    render: epicPage("e1", { tab: "activity" }),
    beforeEach({ msw }) {
        msw.use(
            ...mockEpics(),
            http.get(`${EPIC_URL}/activity`, () => HttpResponse.json(sampleEpicActivity)),
            http.get(`${EPIC_URL}/comments`, () => HttpResponse.json(sampleEpicComments)),
        )
    },
})

export const ActivityTabMobile = meta.story({
    ...ActivityTab.input,
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

const PAGE_ID = "01900000-0000-7000-8000-000000000099"
const LINKED_EPIC_ID = "01900000-0000-7000-8000-0000000000e2"

export const LinksInDescription = meta.story({
    render: epicPage(),
    beforeEach({ msw }) {
        msw.use(
            ...mockEpics([{ ...epic, description: `see [[page:${PAGE_ID}]] and [[epic:${LINKED_EPIC_ID}]] here` }]),
            http.get("/api/workspaces/:slug/link-targets", () =>
                HttpResponse.json([
                    { id: PAGE_ID, kind: "page", title: "Runbook", home: "wiki", state: "live" },
                    { id: LINKED_EPIC_ID, kind: "epic", title: "Store review", home: "MOB", state: "live" },
                ]),
            ),
        )
    },
})

export const NoIssues = meta.story({
    render: epicPage(),
    beforeEach({ msw }) {
        msw.use(
            ...mockEpics(
                [{ ...epic, state: "planned", counted_issues: 0, completed_issues: 0, category_counts: noCounts }],
                issuesInEpic([]),
            ),
        )
    },
})

export const Loading = meta.story({
    render: epicPage(),
    beforeEach({ msw }) {
        msw.use(http.get(EPICS_URL, async () => delay("infinite")))
    },
})

export const NotFound = meta.story({
    render: epicPage("missing"),
    beforeEach({ msw }) {
        msw.use(...mockEpics())
    },
})

export const Mobile = meta.story({
    render: epicPage(),
    globals: { viewport: { value: "mobile1", isRotated: false } },
    beforeEach({ msw }) {
        msw.use(...mockEpics())
    },
})

export const DeleteConfirm = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockEpics())
    },
})

export const DeleteCanceled = meta.story({
    render: epicPage(),
    beforeEach({ msw }) {
        msw.use(...mockEpics())
    },
})

const onDelete = fn()

export const DeleteReturnsToEpics = meta.story({
    render: epicPage(),
    beforeEach({ msw }) {
        onDelete.mockClear()
        let epics = [epic]
        msw.use(
            http.get(EPICS_URL, () => HttpResponse.json(epics)),
            http.get("/api/workspaces/:slug/projects/:projectId/issues", () =>
                HttpResponse.json(issuesInEpic([0, 1, 2])),
            ),
            http.delete(EPIC_URL, () => {
                epics = []
                onDelete()
                return new HttpResponse(null, { status: 204 })
            }),
        )
    },
})

export const SaveError = meta.story({
    render: epicPage(),
    beforeEach({ msw }) {
        msw.use(
            ...mockEpics(),
            http.patch(EPIC_URL, () => HttpResponse.json({ message: "Title is too long" }, { status: 422 })),
        )
    },
})

const issuesPatch = (onPatch: (body: unknown) => void, status = 200) =>
    http.patch("/api/workspaces/:slug/projects/:projectId/issues/:issueId", async ({ request, params }) => {
        const body = (await request.json()) as { epic_id: string | null }
        onPatch(body)
        if (status !== 200)
            return HttpResponse.json({ message: "This epic does not belong to the project." }, { status })
        const issue = sampleIssues.find((candidate) => candidate.issue_id === params.issueId)
        return HttpResponse.json({ ...issue, ...body })
    })

const onPatch = fn()

export const HeaderActions = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockEpics())
    },
})

export const HeaderActionsMobile = meta.story({
    ...HeaderActions.input,
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const LongTitleMobile = meta.story({
    beforeEach({ msw }) {
        msw.use(
            ...mockEpics([
                { ...epic, title: "Offline synchronisation and conflict resolution for the mobile checkout flow" },
            ]),
        )
    },
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const AddIssuePicked = meta.story({
    beforeEach({ msw }) {
        onPatch.mockClear()
        msw.use(...mockEpics(), issuesPatch(onPatch))
    },
})

export const AddIssueFails = meta.story({
    beforeEach({ msw }) {
        onPatch.mockClear()
        msw.use(...mockEpics(), issuesPatch(onPatch, 422))
    },
})

export const NewIssueInEpic = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockEpics())
    },
})
const before = sampleEpic({ epic_id: "e0", title: "Store review", target_date: "2026-11-01" })
const after = sampleEpic({ epic_id: "e2", title: "Payments v2", target_date: "2027-01-10" })
const withNeighbors = () => mockEpics([epic, after, before])

export const CommandMenuListsEpicCommandsFirst = meta.story({
    beforeEach({ msw }) {
        msw.use(...withNeighbors())
    },
})

export const EpicGroupFirstWithAFocusedRow = meta.story({
    beforeEach({ msw }) {
        msw.use(...withNeighbors())
    },
})

export const EpicMenuMatchesCommandMenu = meta.story({
    beforeEach({ msw }) {
        msw.use(...withNeighbors())
    },
})

const onLead = fn()

export const ChangeLeadFromCommandMenu = meta.story({
    beforeEach({ msw }) {
        onLead.mockClear()
        msw.use(
            ...mockEpics(),
            http.patch(EPIC_URL, async ({ request }) => {
                const body = (await request.json()) as { lead_id: string }
                onLead(body)
                return HttpResponse.json({ ...epic, ...body })
            }),
        )
    },
})

export const CopyEpicLinkFromCommandMenu = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockEpics())
    },
})

export const DeleteFromCommandMenu = meta.story({
    render: epicPage(),
    beforeEach({ msw }) {
        onDelete.mockClear()
        let epics = [epic]
        msw.use(
            http.get(EPICS_URL, () => HttpResponse.json(epics)),
            http.get("/api/workspaces/:slug/projects/:projectId/issues", () =>
                HttpResponse.json(issuesInEpic([0, 1, 2])),
            ),
            http.delete(EPIC_URL, () => {
                epics = []
                onDelete()
                return new HttpResponse(null, { status: 204 })
            }),
        )
    },
})

export const NextEpicFromCommandMenu = meta.story({
    beforeEach({ msw }) {
        msw.use(...withNeighbors())
    },
})

export const CStartsAnIssueInThisEpicOnColdLoad = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockEpics())
    },
})

export const ChangeLeadOnMobile = meta.story({
    globals: { viewport: { value: "mobile1", isRotated: false } },
    beforeEach({ msw }) {
        localStorage.removeItem("denrei.epic.properties")
        msw.use(...mockEpics())
    },
})

export const AddIssuesFromCommandMenu = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockEpics())
    },
})

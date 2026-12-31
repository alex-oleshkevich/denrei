import { delay, HttpResponse, http } from "msw"
import { fn } from "storybook/test"
import type { WorkspaceMembership } from "@/auth/queries"
import { Route } from "@/routes/$workspace/projects.$key.epics.index"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import { noCounts, sampleEpic, sampleEpics } from "./epics-sample"

const EPICS_URL = "/api/workspaces/:slug/projects/:projectId/epics"

let workspaceNumber = 0

// The data layer caches collections per workspace across stories, so each story gets a workspace of its own.
const epicsPage = (search?: Record<string, string>) => {
    workspaceNumber += 1
    const slug = `story-epics-${workspaceNumber}`
    const user = { ...sampleUser, workspaces: [{ ...(sampleUser.workspaces[0] as WorkspaceMembership), slug }] }
    return () => <AppAt to={Route.to} params={{ workspace: slug, key: "MOB" }} search={search} user={user} />
}

const epics = sampleEpics.map((epic) => ({ ...epic, lead_id: sampleUser.user_id }))

const meta = preview.meta({
    title: "Pages/Epics/Epics",
    parameters: screen,
})

export const Default = meta.story({
    render: epicsPage(),
    beforeEach({ msw }) {
        msw.use(http.get(EPICS_URL, () => HttpResponse.json(epics)))
    },
})

export const Empty = meta.story({
    render: epicsPage(),
    beforeEach({ msw }) {
        msw.use(http.get(EPICS_URL, () => HttpResponse.json([])))
    },
})

export const Loading = meta.story({
    render: epicsPage(),
    beforeEach({ msw }) {
        msw.use(http.get(EPICS_URL, async () => delay("infinite")))
    },
})

export const LoadError = meta.story({
    render: epicsPage(),
    beforeEach({ msw }) {
        msw.use(http.get(EPICS_URL, () => HttpResponse.json({ message: "Server error" }, { status: 500 })))
    },
})

export const DoneTab = meta.story({
    render: epicsPage(),
    beforeEach({ msw }) {
        msw.use(http.get(EPICS_URL, () => HttpResponse.json(epics)))
    },
})

export const NoLead = meta.story({
    render: epicsPage({ lead: "none" }),
    beforeEach({ msw }) {
        msw.use(
            http.get(EPICS_URL, () =>
                HttpResponse.json([...epics, sampleEpic({ epic_id: "e-nolead", title: "Unowned", lead_id: null })]),
            ),
        )
    },
})

export const SortedByProgress = meta.story({
    render: epicsPage(),
    beforeEach({ msw }) {
        msw.use(http.get(EPICS_URL, () => HttpResponse.json(epics)))
    },
})

export const Mobile = meta.story({
    render: epicsPage(),
    globals: { viewport: { value: "mobile1", isRotated: false } },
    beforeEach({ msw }) {
        msw.use(http.get(EPICS_URL, () => HttpResponse.json(epics)))
    },
})

export const CreatingStaysOnTheList = meta.story({
    render: epicsPage(),
    beforeEach({ msw }) {
        msw.use(
            http.get(EPICS_URL, () => HttpResponse.json([])),
            http.post(EPICS_URL, async ({ request }) =>
                HttpResponse.json(
                    sampleEpic({
                        ...((await request.json()) as { title: string }),
                        epic_id: "e-new",
                        lead_id: null,
                        target_date: null,
                        state: "planned",
                        counted_issues: 0,
                        completed_issues: 0,
                        category_counts: noCounts,
                    }),
                    { status: 201 },
                ),
            ),
        )
    },
})

const onDeleteEpic = fn()

export const RightClickEpicRow = meta.story({
    render: epicsPage(),
    beforeEach({ msw }) {
        onDeleteEpic.mockClear()
        msw.use(
            http.get(EPICS_URL, () => HttpResponse.json(epics)),
            http.delete(`${EPICS_URL}/:epicId`, ({ params }) => {
                onDeleteEpic(params.epicId)
                return new HttpResponse(null, { status: 204 })
            }),
        )
    },
})

export const RightClickOffTheRows = meta.story({
    render: epicsPage(),
    beforeEach({ msw }) {
        msw.use(http.get(EPICS_URL, () => HttpResponse.json(epics)))
    },
})

export const Trashed = meta.story({
    render: epicsPage({ state: "trashed" }),
    beforeEach: ({ msw }) =>
        msw.use(
            http.get(EPICS_URL, ({ request }) =>
                HttpResponse.json(
                    new URL(request.url).searchParams.get("trashed") === "only"
                        ? sampleEpics.slice(1, 4).map((epic) => ({ ...epic, deleted_at: "2026-12-22T10:00:00Z" }))
                        : epics,
                ),
            ),
        ),
})

import { delay, HttpResponse, http } from "msw"
import { screen as documentScreen, expect, waitFor, within } from "storybook/test"
import type { WorkspaceMembership } from "@/auth/queries"
import { Route } from "@/routes/$workspace/projects.$key.$section"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen, settled } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import { sampleEpic, sampleEpics } from "./epics-sample"

const EPICS_URL = "/api/workspaces/:slug/projects/:projectId/epics"
const WAIT = { timeout: 5000 }

let workspaceNumber = 0

// The data layer caches collections per workspace across stories, so each story gets a workspace of its own.
const epicsPage = () => {
    workspaceNumber += 1
    const slug = `story-epics-${workspaceNumber}`
    const user = { ...sampleUser, workspaces: [{ ...(sampleUser.workspaces[0] as WorkspaceMembership), slug }] }
    return () => <AppAt to={Route.to} params={{ workspace: slug, key: "MOB", section: "epics" }} user={user} />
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
    play: async (context) => {
        await settled(context)
        const { canvas } = context
        await expect(await canvas.findByText("Mobile app / Epics")).toBeVisible()
        await expect(canvas.getByRole("link", { name: "Epics" })).toHaveAttribute("data-status", "active")
        const list = await canvas.findByRole("group", { name: "Epics" }, WAIT)
        await expect(list.querySelectorAll("[data-list-row]")).toHaveLength(epics.length)
        await expect(within(list).getByRole("link", { name: /Offline sync/ })).toBeVisible()
    },
})

export const Empty = meta.story({
    render: epicsPage(),
    beforeEach({ msw }) {
        msw.use(http.get(EPICS_URL, () => HttpResponse.json([])))
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByText("No epics yet", undefined, WAIT)).toBeVisible()
    },
})

export const Loading = meta.story({
    render: epicsPage(),
    beforeEach({ msw }) {
        msw.use(http.get(EPICS_URL, async () => delay("infinite")))
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByRole("status", { name: "Loading epics" }, WAIT)).toBeVisible()
    },
})

export const LoadError = meta.story({
    render: epicsPage(),
    beforeEach({ msw }) {
        msw.use(http.get(EPICS_URL, () => HttpResponse.json({ message: "Server error" }, { status: 500 })))
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByText("Could not load epics", undefined, WAIT)).toBeVisible()
        await expect(context.canvas.getByRole("button", { name: "Retry" })).toBeVisible()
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
                    }),
                    { status: 201 },
                ),
            ),
        )
    },
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        await userEvent.click(await canvas.findByRole("button", { name: "New epic" }, WAIT))
        const body = within(document.body)
        await userEvent.type(await body.findByLabelText("Title"), "Offline sync")
        await userEvent.click(body.getByRole("button", { name: "Create epic" }))

        await waitFor(() => expect(documentScreen.queryByRole("dialog", { name: "New epic" })).toBeNull())
        await expect(await canvas.findByRole("link", { name: /Offline sync/ })).toHaveAttribute(
            "href",
            expect.stringMatching(/\/projects\/MOB\/epics\/e-new$/),
        )
        await expect(canvas.queryByText("No epics yet")).toBeNull()
        await expect(await body.findByText("Created epic")).toBeVisible()
    },
})

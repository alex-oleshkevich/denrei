import type { StoryContext } from "@storybook/react-vite"
import { delay, HttpResponse, http } from "msw"
import { expect, fn, waitFor, within } from "storybook/test"
import type { WorkspaceMembership } from "@/auth/queries"
import { Route } from "@/routes/$workspace/projects.$key.epics.$epic_id"
import { sampleIssues, sampleUser } from "@/test/sample-data"
import { AppAt, expectCurrentCrumbVisible, screen, settled } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import { EpicPage } from "./EpicPage"
import { sampleEpic } from "./epics-sample"

const EPICS_URL = "/api/workspaces/:slug/projects/:projectId/epics"
const EPIC_URL = `${EPICS_URL}/:epicId`
const WAIT = { timeout: 5000 }
const EPIC_ISSUE_COUNT = 4

let workspaceNumber = 0

// The data layer caches collections per workspace across stories, so each story gets a workspace of its own.
const epicPage = (epic_id = "e1") => {
    workspaceNumber += 1
    const slug = `story-epic-${workspaceNumber}`
    const user = { ...sampleUser, workspaces: [{ ...(sampleUser.workspaces[0] as WorkspaceMembership), slug }] }
    return () => <AppAt to={Route.to} params={{ workspace: slug, key: "MOB", epic_id }} user={user} />
}

const epic = sampleEpic({
    epic_id: "e1",
    title: "Offline sync",
    description: "Cache the last 7 days of issues so the app works on a plane.",
    hue: "teal",
    lead_id: sampleUser.user_id,
    counted_issues: EPIC_ISSUE_COUNT,
    completed_issues: 1,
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
    args: { workspace: "acme", projectKey: "MOB", epic_id: "e1" },
    parameters: screen,
    render: epicPage(),
})

export const Loaded = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockEpics())
    },
    play: async (context) => {
        await settled(context)
        const { canvas } = context
        await expect(await canvas.findByLabelText("Epic title", undefined, WAIT)).toHaveValue("Offline sync")
        await expect(canvas.getByRole("navigation", { name: "Breadcrumb" })).toHaveTextContent("Epics")
        await expect(canvas.getByRole("progressbar")).toHaveAttribute("aria-valuetext", "1 of 4 issues completed")
        const list = await canvas.findByRole("group", { name: "Issues" }, WAIT)
        await waitFor(() => expect(list.querySelectorAll("[data-list-row]")).toHaveLength(EPIC_ISSUE_COUNT))
    },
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
    play: async (context) => {
        await settled(context)
        const description = await context.canvas.findByRole("textbox", { name: "Description" }, WAIT)
        await expect(await within(description).findByRole("link", { name: "Runbook" })).toHaveAttribute(
            "href",
            expect.stringMatching(new RegExp(`/pages/runbook-${PAGE_ID}$`)),
        )
        await expect(within(description).getByRole("link", { name: "Store review" })).toHaveAttribute(
            "href",
            expect.stringMatching(new RegExp(`/projects/MOB/epics/${LINKED_EPIC_ID}$`)),
        )
    },
})

export const NoIssues = meta.story({
    render: epicPage(),
    beforeEach({ msw }) {
        msw.use(...mockEpics([{ ...epic, state: "planned", counted_issues: 0, completed_issues: 0 }], issuesInEpic([])))
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByText("No issues in this epic", undefined, WAIT)).toBeVisible()
        await expect(context.canvas.getByText("Use Add issues to put issues in this epic.")).toBeVisible()
    },
})

export const Loading = meta.story({
    render: epicPage(),
    beforeEach({ msw }) {
        msw.use(http.get(EPICS_URL, async () => delay("infinite")))
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByRole("status", { name: "Loading epic" }, WAIT)).toBeVisible()
    },
})

export const NotFound = meta.story({
    render: epicPage("missing"),
    beforeEach({ msw }) {
        msw.use(...mockEpics())
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByText("Epic not found", { selector: "p" }, WAIT)).toBeVisible()
        await expect(context.canvas.getByRole("link", { name: "Go to inbox" })).toBeVisible()
    },
})

export const Mobile = meta.story({
    render: epicPage(),
    globals: { viewport: { value: "mobile1", isRotated: false } },
    beforeEach({ msw }) {
        msw.use(...mockEpics())
    },
    play: async (context) => {
        await settled(context)
        await context.userEvent.click(await context.canvas.findByRole("button", { name: /^Properties/ }, WAIT))
        const heading = await context.canvas.findByRole("heading", { name: "Properties" })
        await expect((heading.firstElementChild as HTMLElement).getBoundingClientRect().width).toBeLessThanOrEqual(1)
    },
})

const openDeleteConfirm = async ({ canvas, userEvent }: Pick<StoryContext, "canvas" | "userEvent">) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Epic actions" }, WAIT))
    await userEvent.click(await within(document.body).findByRole("menuitem", { name: "Delete epic" }))
    return within(document.body).findByRole("alertdialog", { name: "Delete this epic?" })
}

export const DeleteConfirm = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockEpics())
    },
    play: async (context) => {
        await settled(context)
        await expect(await openDeleteConfirm(context)).toBeVisible()
    },
})

export const DeleteCanceled = meta.story({
    render: epicPage(),
    beforeEach({ msw }) {
        msw.use(...mockEpics())
    },
    play: async (context) => {
        await settled(context)
        const dialog = await openDeleteConfirm(context)
        await context.userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }))
        await waitFor(() => expect(document.querySelector("[role=alertdialog]")).toBeNull())
        await expect(context.canvas.getByLabelText("Epic title")).toHaveValue("Offline sync")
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
    play: async (context) => {
        await settled(context)
        const dialog = await openDeleteConfirm(context)
        await context.userEvent.click(within(dialog).getByRole("button", { name: "Delete epic" }))
        await expect(await context.canvas.findByRole("tab", { name: "All epics" }, WAIT)).toBeVisible()
        await waitFor(() => expect(onDelete).toHaveBeenCalledTimes(1))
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
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        const title = await canvas.findByLabelText("Epic title", undefined, WAIT)
        await userEvent.type(title, " v2{Enter}")
        await expect(await within(document.body).findByText("Title is too long")).toBeVisible()
        await expect(title).toHaveValue("Offline sync")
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

const pickIssue = async ({ canvas, userEvent }: Pick<StoryContext, "canvas" | "userEvent">) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Add issues" }, WAIT))
    return within(document.body).findByRole("option", { name: /^MOB-8 / }, WAIT)
}

const onPatch = fn()

export const HeaderActions = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockEpics())
    },
    play: async (context) => {
        await settled(context)
        const { canvas } = context
        await expect(await canvas.findByRole("button", { name: "Add issues" }, WAIT)).toBeVisible()
        await expect(canvas.getByRole("button", { name: "New issue" })).toBeVisible()
        await expect(canvas.getByRole("button", { name: "Epic actions" })).toBeVisible()
    },
})

export const HeaderActionsMobile = meta.story({
    ...HeaderActions.input,
    globals: { viewport: { value: "mobile1", isRotated: false } },
    play: async (context) => {
        await settled(context)
        await expectCurrentCrumbVisible(context)
    },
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
    play: async (context) => {
        await settled(context)
        await expectCurrentCrumbVisible(context)
    },
})

export const AddIssuePicked = meta.story({
    beforeEach({ msw }) {
        onPatch.mockClear()
        msw.use(...mockEpics(), issuesPatch(onPatch))
    },
    play: async (context) => {
        await settled(context)
        const option = await pickIssue(context)
        await context.userEvent.click(option)
        await waitFor(() => expect(onPatch).toHaveBeenCalledWith({ epic_id: "e1" }), WAIT)
        await expect(await within(document.body).findByRole("option", { name: /^MOB-8 / })).toBeVisible()
        await waitFor(() =>
            expect(
                context.canvas.getByRole("group", { name: "Issues" }).querySelectorAll("[data-list-row]"),
            ).toHaveLength(EPIC_ISSUE_COUNT + 1),
        )
    },
})

export const AddIssueFails = meta.story({
    beforeEach({ msw }) {
        onPatch.mockClear()
        msw.use(...mockEpics(), issuesPatch(onPatch, 422))
    },
    play: async (context) => {
        await settled(context)
        await context.userEvent.click(await pickIssue(context))
        await expect(
            await within(document.body).findByText("This epic does not belong to the project.", undefined, WAIT),
        ).toBeVisible()
        await expect(
            context.canvas.getByRole("group", { name: "Issues" }).querySelectorAll("[data-list-row]"),
        ).toHaveLength(EPIC_ISSUE_COUNT)
    },
})

export const NewIssueInEpic = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockEpics())
    },
    play: async (context) => {
        await settled(context)
        await context.userEvent.click(await context.canvas.findByRole("button", { name: "New issue" }, WAIT))
        const dialog = await within(document.body).findByRole("dialog", undefined, WAIT)
        await expect(within(dialog).getByRole("button", { name: "Remove epic" })).toBeInTheDocument()
        await expect(within(dialog).getByText("Offline sync")).toBeInTheDocument()
    },
})

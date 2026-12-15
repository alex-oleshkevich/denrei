import { delay, HttpResponse, http } from "msw"
import { screen as documentScreen, expect, fn, waitFor, within } from "storybook/test"
import type { WorkspaceMembership } from "@/auth/queries"
import { Route } from "@/routes/$workspace/projects.$key.epics.index"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen, settled } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import { sampleEpic, sampleEpics } from "./epics-sample"

const EPICS_URL = "/api/workspaces/:slug/projects/:projectId/epics"
const WAIT = { timeout: 5000 }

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
    play: async (context) => {
        await settled(context)
        const { canvas } = context
        const breadcrumb = await canvas.findByRole("navigation", { name: "Breadcrumb" })
        await waitFor(() => expect(breadcrumb).toHaveTextContent("Mobile app"))
        await expect(breadcrumb).toHaveTextContent("Epics")
        await expect(canvas.getByRole("link", { name: "Epics" })).toHaveAttribute("data-status", "active")
        await expect(canvas.getByRole("tab", { name: "Active", selected: true })).toBeVisible()
        await expect(canvas.getByRole("button", { name: "Filters" })).toBeVisible()
        const list = await canvas.findByRole("group", { name: "Epics" }, WAIT)
        await expect(list.querySelectorAll("[data-list-row]")).toHaveLength(
            epics.filter((e) => e.state !== "done").length,
        )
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
        await expect(context.canvas.getByRole("tab", { name: "Active" })).toBeVisible()
        await expect(context.canvas.getByRole("button", { name: "Filters" })).toBeVisible()
        await expect(context.canvas.getByRole("button", { name: "Retry" })).toBeVisible()
    },
})

export const DoneTab = meta.story({
    render: epicsPage(),
    beforeEach({ msw }) {
        msw.use(http.get(EPICS_URL, () => HttpResponse.json(epics)))
    },
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        await userEvent.click(await canvas.findByRole("tab", { name: "Done" }, WAIT))
        await waitFor(() => expect(canvas.getByRole("tab", { name: "Done", selected: true })).toBeVisible())
        const list = await canvas.findByRole("group", { name: "Epics" }, WAIT)
        await expect(list.querySelectorAll("[data-list-row]")).toHaveLength(
            epics.filter((e) => e.state === "done").length,
        )
        await expect(within(list).queryByRole("link", { name: /Offline sync/ })).toBeNull()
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
    play: async (context) => {
        await settled(context)
        const list = await context.canvas.findByRole("group", { name: "Epics" }, WAIT)
        await expect(list.querySelectorAll("[data-list-row]")).toHaveLength(1)
        await expect(within(list).getByRole("link", { name: /Unowned/ })).toBeVisible()
    },
})

export const SortedByProgress = meta.story({
    render: epicsPage(),
    beforeEach({ msw }) {
        msw.use(http.get(EPICS_URL, () => HttpResponse.json(epics)))
    },
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        await userEvent.click(await canvas.findByRole("button", { name: "Progress" }, WAIT))
        await waitFor(() =>
            expect(canvas.getByRole("button", { name: "Progress" })).toHaveAttribute("aria-pressed", "true"),
        )
        const list = await canvas.findByRole("group", { name: "Epics" }, WAIT)
        const ratio = (epic: (typeof epics)[number]) =>
            epic.counted_issues ? epic.completed_issues / epic.counted_issues : 0
        const expected = epics
            .filter((e) => e.state !== "done")
            .sort((a, b) => ratio(b) - ratio(a) || a.title.localeCompare(b.title))
        const links = within(list).getAllByRole("link")
        await expect(links[0]).toHaveTextContent(expected[0]?.title ?? "")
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
    play: async (context) => {
        // GIVEN the epics list
        await settled(context)
        const list = await context.canvas.findByRole("group", { name: "Epics" }, WAIT)
        const row = list.querySelectorAll("[data-list-row]")[1] as HTMLElement
        const epicId = row.querySelector("a")?.getAttribute("href")?.split("/").pop()

        // WHEN the user right-clicks the second row
        await context.userEvent.pointer({ keys: "[MouseRight]", target: row })

        // THEN the menu holds the row's commands and no pickers
        const menu = await documentScreen.findByRole("menu")
        const items = within(menu).getAllByRole("menuitem")
        await expect(items.map((item) => item.textContent)).toEqual(["New issueC", "Copy epic link", "Delete epic"])

        // WHEN the user deletes it and confirms
        await context.userEvent.click(within(menu).getByRole("menuitem", { name: "Delete epic" }))
        const dialog = await documentScreen.findByRole("alertdialog", { name: "Delete this epic?" })
        await context.userEvent.click(within(dialog).getByRole("button", { name: "Delete epic" }))

        // THEN the row's epic is deleted
        await waitFor(() => expect(onDeleteEpic).toHaveBeenCalledWith(epicId), WAIT)
    },
})

export const RightClickOffTheRows = meta.story({
    render: epicsPage(),
    beforeEach({ msw }) {
        msw.use(http.get(EPICS_URL, () => HttpResponse.json(epics)))
    },
    play: async (context) => {
        // GIVEN the epics list
        await settled(context)
        await context.canvas.findByRole("group", { name: "Epics" }, WAIT)

        // WHEN the user right-clicks the column header
        const header = context.canvas.getByRole("button", { name: "Name" })
        await context.userEvent.pointer({ keys: "[MouseRight]", target: header })

        // THEN no menu opens
        await expect(documentScreen.queryByRole("menu")).toBeNull()
    },
})

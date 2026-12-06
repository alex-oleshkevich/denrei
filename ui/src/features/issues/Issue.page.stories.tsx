import type { StoryContext } from "@storybook/react-vite"
import { delay, HttpResponse, http } from "msw"
import { useState } from "react"
import { expect, fn, screen, waitFor } from "storybook/test"
import { ShellDrawerProvider } from "@/layouts/shell-drawer"
import { Route } from "@/routes/$workspace/issue.$key"
import { sampleIssue, sampleProjects, sampleStatuses, sampleUser } from "@/test/sample-data"
import { AppAt, screen as screenParameters, settled } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import { IssuePage } from "./IssuePage"

type PlayContext = StoryContext
const issue = sampleIssue
const mobile = sampleProjects[1]

const issueAt = (slug: string, key: string) => () => (
    <AppAt
        to={Route.to}
        params={{ workspace: slug, key }}
        user={{
            ...sampleUser,
            workspaces: [{ workspace_id: `ws-${slug}`, name: slug, slug, role: "owner" }],
        }}
    />
)

const onPatch = fn()

async function openProperties({ canvas, userEvent }: Pick<PlayContext, "canvas" | "userEvent">) {
    const toggle = await canvas.findByRole("button", { name: /^Properties/, expanded: false }).catch(() => null)
    if (toggle?.offsetParent) await userEvent.click(toggle)
}

const meta = preview.meta({
    title: "Pages/Issues/Issue",
    parameters: screenParameters,
})

export const Default = meta.story({
    render: issueAt("issue-default", "MOB-12"),
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByRole("textbox", { name: "Issue title" })).toHaveValue(issue.title)
        await openProperties(context)
        await expect(context.canvas.getByRole("heading", { name: "Properties" })).toBeVisible()
        await expect(context.canvas.getByRole("link", { name: "Mobile app" })).toBeVisible()
    },
})

export const EditsSaveOnBlur = meta.story({
    render: issueAt("issue-edit", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(
            http.patch("/api/workspaces/issue-edit/projects/:projectId/issues/:issueId", async ({ request }) =>
                HttpResponse.json({ ...issue, ...((await request.json()) as object) }),
            ),
        )
    },
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        const title = await canvas.findByRole("textbox", { name: "Issue title" })
        await userEvent.clear(title)
        await userEvent.type(title, "Renamed from the page")
        await userEvent.tab()
        await expect(await canvas.findByDisplayValue("Renamed from the page")).toBeVisible()

        await openProperties(context)
        await userEvent.click(canvas.getByRole("button", { name: /^Backlog/ }))
        await userEvent.click(await screen.findByRole("option", { name: /Done/ }))
        await expect(await canvas.findByRole("button", { name: /^Done/ })).toBeVisible()
    },
})

export const SavesPropertyRequest = meta.story({
    render: issueAt("issue-request", "MOB-12"),
    beforeEach({ msw }) {
        onPatch.mockClear()
        msw.use(
            http.patch("/api/workspaces/issue-request/projects/:projectId/issues/:issueId", async ({ request }) => {
                const body = await request.json()
                onPatch(body)
                return HttpResponse.json({ ...issue, ...(body as object) })
            }),
        )
    },
    play: async (context) => {
        await settled(context)
        await openProperties(context)
        const row = (await context.canvas.findAllByRole("button", { name: /^No priority/ })).find(
            (button) => button.offsetParent,
        )
        if (row) await context.userEvent.click(row)
        await context.userEvent.click(await screen.findByRole("option", { name: /Urgent/ }))
        await expect(await context.canvas.findByRole("button", { name: /^Urgent/ })).toBeVisible()
        await waitFor(() => expect(onPatch).toHaveBeenCalledWith({ priority: 1 }))
    },
})

export const PreviousAndNextFollowTheListOrder = meta.story({
    render: issueAt("issue-neighbors", "MOB-12"),
    play: async (context) => {
        await settled(context)
        const { canvas } = context
        await expect(await canvas.findByRole("link", { name: "Previous issue" })).toHaveAttribute(
            "href",
            "/issue-neighbors/issue/MOB-8",
        )
        await expect(canvas.getByRole("link", { name: "Next issue" })).toHaveAttribute(
            "href",
            "/issue-neighbors/issue/MOB-11",
        )
    },
})

export const DeleteOffersUndo = meta.story({
    render: issueAt("issue-delete", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(
            http.delete("/api/workspaces/issue-delete/projects/:projectId/issues/:issueId", () =>
                HttpResponse.json({ ...issue, deleted_at: "2026-03-01T10:00:00Z" }),
            ),
            http.post("/api/workspaces/issue-delete/projects/:projectId/issues/:issueId/restore", () =>
                HttpResponse.json(issue),
            ),
        )
    },
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        await userEvent.click(await canvas.findByRole("button", { name: "Issue actions" }))
        await userEvent.click(await screen.findByRole("menuitem", { name: "Delete" }))
        await expect(await canvas.findByText("MOB-12 is deleted")).toBeVisible()

        await userEvent.click(await screen.findByRole("button", { name: "Undo" }))
        await expect(await canvas.findByRole("textbox", { name: "Issue title" })).toHaveValue(issue.title)
    },
})

const deletedIssue = { ...issue, deleted_at: "2026-03-01T10:00:00Z" }
const deletedHandlers = () => [
    http.get("/api/workspaces/:slug/projects/:projectId/issues", () => HttpResponse.json([deletedIssue])),
    http.get("/api/workspaces/:slug/projects/:projectId/statuses", () => HttpResponse.json(sampleStatuses)),
    http.post("/api/workspaces/:slug/projects/:projectId/issues/:issueId/restore", () => HttpResponse.json(issue)),
]

export const DeletedIssueCanBeRestored = meta.story({
    render: issueAt("issue-deleted", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(...deletedHandlers())
    },
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        await expect(await canvas.findByText("MOB-12 is deleted")).toBeVisible()
        await expect(canvas.queryByRole("button", { name: "Issue actions" })).toBeNull()

        await userEvent.click(canvas.getByRole("button", { name: "Restore" }))
        await expect(await canvas.findByRole("textbox", { name: "Issue title" })).toHaveValue(issue.title)
    },
})

export const DeletedMobile = meta.story({
    render: issueAt("issue-deleted-mobile", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(...deletedHandlers())
    },
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const DeletedDark = meta.story({
    render: issueAt("issue-deleted-dark", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(...deletedHandlers())
    },
    globals: { theme: "dark" },
})

export const Loading = meta.story({
    render: issueAt("issue-loading", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/workspaces/:slug/projects/:projectId/issues", async () => {
                await delay("infinite")
                return HttpResponse.json([])
            }),
        )
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByRole("status", { name: "Loading issue" })).toBeVisible()
    },
})

export const UnknownKeyIsNotFound = meta.story({
    render: issueAt("issue-missing", "MOB-999"),
    beforeEach({ msw }) {
        msw.use(http.get("/api/workspaces/:slug/issues/:key", () => new HttpResponse(null, { status: 404 })))
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findAllByText("Issue not found")).toHaveLength(2)
    },
})

const rekeyedProjects = sampleProjects.map((project) => (project === mobile ? { ...project, key: "APP" } : project))
const rekeyedHandlers = () => [
    http.get("/api/workspaces/:slug/projects", () => HttpResponse.json(rekeyedProjects)),
    http.get("/api/workspaces/:slug/issues/:key", () => new HttpResponse(null, { status: 404 })),
]

export const OldKeyAfterAKeyChangeIsNotFound = meta.story({
    render: issueAt("issue-old-key", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(...rekeyedHandlers())
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findAllByText("Issue not found")).toHaveLength(2)
    },
})

export const NewKeyAfterAKeyChangeWorks = meta.story({
    render: issueAt("issue-new-key", "APP-12"),
    beforeEach({ msw }) {
        msw.use(...rekeyedHandlers())
    },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByRole("textbox", { name: "Issue title" })).toHaveValue(issue.title)
        await expect(context.canvas.getAllByText("APP-12").length).toBeGreaterThan(0)
    },
})

function KeySwitcher() {
    const [key, setKey] = useState("MOB-999")
    return (
        <ShellDrawerProvider drawer={null}>
            <button type="button" onClick={() => setKey("MOB-500")}>
                Go to MOB-500
            </button>
            <div className="flex h-svh">
                <IssuePage workspace="issue-switch" issueKey={key} />
            </div>
        </ShellDrawerProvider>
    )
}

export const NotFoundDoesNotStickToTheNextIssue = meta.story({
    render: () => <KeySwitcher />,
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/workspaces/:slug/issues/MOB-999", () => new HttpResponse(null, { status: 404 })),
            http.get("/api/workspaces/:slug/issues/MOB-500", async () => {
                await delay(500)
                return HttpResponse.json({ ...issue, issue_id: "01900000-0000-7000-8000-000000000500", number: 500 })
            }),
        )
    },
    play: async ({ canvas, userEvent }) => {
        await expect((await canvas.findAllByText("Issue not found")).length).toBeGreaterThan(0)

        await userEvent.click(canvas.getByRole("button", { name: "Go to MOB-500" }))

        await expect(await canvas.findByRole("status", { name: "Loading issue" })).toBeVisible()
        await expect(canvas.queryByText("Issue not found")).toBeNull()
    },
})

export const LongTitleAndDescription = meta.story({
    render: issueAt("issue-long", "MOB-12"),
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/workspaces/:slug/projects/:projectId/issues", () =>
                HttpResponse.json([
                    {
                        ...issue,
                        title: "Checkout fails when the cart holds more than twenty items and the shipping address includes a very long second line that wraps onto many lines of the title",
                        description: `${"A paragraph that keeps going. ".repeat(80)}\n\n${"x".repeat(200)}`,
                    },
                ]),
            ),
            http.get("/api/workspaces/:slug/projects/:projectId/statuses", () => HttpResponse.json(sampleStatuses)),
        )
    },
})

export const Mobile = meta.story({
    render: issueAt("issue-mobile", "MOB-12"),
    globals: { viewport: { value: "mobile1", isRotated: false } },
    play: async (context) => {
        await settled(context)
        await context.canvas.findByLabelText("Issue title")
        await context.userEvent.keyboard("s")
        await expect(await screen.findByPlaceholderText("Change status…")).toBeInTheDocument()
        await expect(context.canvas.getByRole("button", { name: /Properties/ })).toHaveAttribute(
            "aria-expanded",
            "true",
        )
    },
})

export const Dark = meta.story({ render: issueAt("issue-dark", "MOB-12"), globals: { theme: "dark" } })

export const WithoutTheShell = meta.story({
    render: () => (
        <ShellDrawerProvider drawer={null}>
            <div className="flex h-svh">
                <IssuePage workspace="issue-bare" issueKey="MOB-12" />
            </div>
        </ShellDrawerProvider>
    ),
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("textbox", { name: "Issue title" })).toBeVisible()
    },
})

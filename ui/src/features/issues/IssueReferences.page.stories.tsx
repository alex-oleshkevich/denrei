import { HttpResponse, http, ws } from "msw"
import { expect, screen, waitFor, within } from "storybook/test"
import { Route } from "@/routes/$workspace/issue.$key"
import { sampleComments, sampleIssue, sampleIssues, sampleMembers, sampleUser } from "@/test/sample-data"
import { AppAt, screen as screenParameters, settled } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import type { ReferenceData } from "./references-data"

const issue = sampleIssue
const ISSUE_PATH = "/api/workspaces/:slug/projects/:projectId/issues/:issueId"
const STORAGE_URL = "https://storage.test/put"
const liveSocket = ws.link("ws://*/api/workspaces/*/ws")
const GRACE = sampleMembers[1]
const sampleAgent = {
    user_id: "01900000-0000-7000-8000-0000000000a5",
    name: "Builder",
    email: "builder@agents.test",
    kind: "agent",
    role: "member",
    status: "active",
    joined_at: "2026-01-04T00:00:00Z",
}
const formerMember = {
    user_id: "01900000-0000-7000-8000-0000000000a4",
    name: "Ada Lovelace",
    email: "ada@example.com",
    role: "member",
    status: "disabled",
    joined_at: "2026-01-04T00:00:00Z",
}

const picture = (fill: string) =>
    `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400"><rect width="640" height="400" fill="${fill}"/></svg>`)}`

const reference = (reference_id: string, fields: Partial<ReferenceData>): ReferenceData => ({
    reference_id,
    file_id: null,
    url: null,
    name: "file",
    kind: "file",
    summary: "",
    added_by: sampleUser.user_id,
    ...fields,
})

const shot = reference("r-shot", {
    file_id: "f-shot",
    name: "checkout-flow.png",
    kind: "image",
    summary: "The checkout flow as designed",
})
const guide = reference("r-guide", {
    url: "https://docs.stripe.com/payments",
    name: "docs.stripe.com",
    kind: "link",
    summary: "Payments guide",
})

const issueAt = (slug: string) => () => (
    <AppAt
        to={Route.to}
        params={{ workspace: slug, key: "MOB-12" }}
        user={{
            ...sampleUser,
            workspaces: [{ workspace_id: `ws-${slug}`, name: slug, slug, role: "owner" }],
        }}
    />
)

function referencesApi(initial: ReferenceData[]) {
    const state = { references: [...initial], posted: [] as object[], patched: [] as object[] }
    const handlers = [
        http.get(`${ISSUE_PATH}/references`, () =>
            HttpResponse.json({ issue_id: issue.issue_id, references: state.references }),
        ),
        http.post(`${ISSUE_PATH}/references`, async ({ request }) => {
            const body = (await request.json()) as { file_id?: string; url?: string; name?: string }
            state.posted.push(body)
            const created = body.url
                ? reference(`r-${state.references.length + 1}`, { url: body.url, name: body.name, kind: "link" })
                : (initial.find((item) => item.file_id === body.file_id) ??
                  reference(`r-${state.references.length + 1}`, {
                      file_id: body.file_id,
                      name: "notes.txt",
                      kind: "file",
                  }))
            state.references = [...state.references.filter((item) => item !== created), created]
            return HttpResponse.json(created, { status: 201 })
        }),
        http.patch(`${ISSUE_PATH}/references/:referenceId`, async ({ params, request }) => {
            const body = (await request.json()) as { summary: string }
            state.patched.push(body)
            state.references = state.references.map((item) =>
                item.reference_id === params.referenceId ? { ...item, ...body } : item,
            )
            return HttpResponse.json(state.references.find((item) => item.reference_id === params.referenceId))
        }),
        http.delete(`${ISSUE_PATH}/references/:referenceId`, ({ params }) => {
            state.references = state.references.filter((item) => item.reference_id !== params.referenceId)
            return new HttpResponse(null, { status: 204 })
        }),
        http.get("/api/workspaces/:slug/files/:fileId", ({ params }) =>
            HttpResponse.json({
                file_id: params.fileId,
                name: "checkout-flow.png",
                mime: "image/png",
                size: 1024,
                url: picture("#6366f1"),
            }),
        ),
        http.post("/api/workspaces/:slug/uploads", () =>
            HttpResponse.json({
                path: "uploads/notes.txt",
                upload: { url: STORAGE_URL, method: "PUT", headers: {} },
            }),
        ),
        http.put(STORAGE_URL, () => new HttpResponse(null, { status: 200 })),
        http.post("/api/workspaces/:slug/files", () =>
            HttpResponse.json({ file_id: "f-new", name: "notes.txt", mime: "text/plain", size: 5 }, { status: 201 }),
        ),
    ]
    return { state, handlers }
}

let current: ReturnType<typeof referencesApi>["state"] | undefined
let mentions: object[] = []
let liveClient: { send: (data: string) => void } | undefined
const push = (sync_id: number, model: string, id: string) =>
    liveClient?.send(
        JSON.stringify({ v: 1, type: "delta", sync_id, changes: [{ model, id, action: "U", data: null }] }),
    )

const meta = preview.meta({
    title: "Pages/Issues/Issue references",
    parameters: screenParameters,
    beforeEach({ msw }) {
        liveClient = undefined
        msw.use(
            liveSocket.addEventListener("connection", ({ client }) => {
                liveClient = client
            }),
            http.get(`${ISSUE_PATH}/mentioned-in`, () => HttpResponse.json({ pages: [], issues: [], epics: [] })),
        )
    },
})

const notes = () => new File(["hello"], "notes.txt", { type: "text/plain" })

// GIVEN an issue without references
// THEN only the add affordance shows
export const EmptyShowsOnlyTheAddButton = meta.story({
    render: issueAt("refs-empty"),
    beforeEach({ msw }) {
        msw.use(...referencesApi([]).handlers)
    },
    play: async (context) => {
        await settled(context)
        const { canvas } = context
        await waitFor(() => expect(canvas.getByRole("button", { name: "Add link or file" })).toBeVisible())
        await expect(canvas.queryByRole("list", { name: "References" })).toBeNull()
        await expect(canvas.queryByRole("button", { name: "References" })).toBeNull()
        await expect(canvas.queryByText("Mentioned in")).toBeNull()
    },
})

// GIVEN the references section
// WHEN a file is dropped
// THEN it uploads and appears as a reference
export const DroppedFileBecomesAReference = meta.story({
    render: issueAt("refs-drop"),
    beforeEach({ msw }) {
        const api = referencesApi([])
        msw.use(...api.handlers)
    },
    play: async (context) => {
        await settled(context)
        const { canvas } = context
        const dataTransfer = new DataTransfer()
        dataTransfer.items.add(notes())
        const target = await canvas.findByRole("button", { name: "Add link or file" })
        target.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }))

        const list = await canvas.findByRole("list", { name: "References" })
        await waitFor(() => expect(within(list).getByText("notes.txt")).toBeVisible())
    },
})

export const AddedLinkShowsInTheList = meta.story({
    render: issueAt("refs-link"),
    beforeEach({ msw }) {
        msw.use(...referencesApi([]).handlers)
    },
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        await userEvent.click(await canvas.findByRole("button", { name: "Add link or file" }))
        await userEvent.click(await screen.findByRole("menuitem", { name: "Add link" }))
        await userEvent.type(await screen.findByLabelText("Address"), "https://example.com/guide{Enter}")

        const list = await canvas.findByRole("list", { name: "References" })
        await expect(await within(list).findByRole("link", { name: "Open example.com" })).toHaveAttribute(
            "href",
            "https://example.com/guide",
        )
    },
})

// GIVEN a reference summary
// WHEN Enter is pressed THEN it saves; WHEN Esc is pressed THEN the edit is dropped
export const SummaryEnterSavesEscapeCancels = meta.story({
    render: issueAt("refs-summary"),
    beforeEach({ msw }) {
        const api = referencesApi([guide])
        msw.use(...api.handlers)
        current = api.state
    },
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        const state = current
        await userEvent.click(await canvas.findByRole("button", { name: "Payments guide" }))
        await userEvent.type(canvas.getByRole("textbox", { name: "Summary of docs.stripe.com" }), "{Escape}")
        await expect(canvas.queryByRole("textbox", { name: /^Summary of/ })).toBeNull()
        await expect(state?.patched).toEqual([])

        await userEvent.click(canvas.getByRole("button", { name: "Payments guide" }))
        const field = canvas.getByRole("textbox", { name: "Summary of docs.stripe.com" })
        await userEvent.clear(field)
        await userEvent.type(field, "Refund rules{Enter}")
        await waitFor(() => expect(canvas.getByRole("button", { name: "Refund rules" })).toBeVisible())
        await expect(state?.patched).toEqual([{ summary: "Refund rules" }])
    },
})

// GIVEN a reference
// WHEN it is removed THEN the toast offers Undo, which restores it
export const RemoveOffersUndo = meta.story({
    render: issueAt("refs-undo"),
    beforeEach({ msw }) {
        const api = referencesApi([shot])
        msw.use(...api.handlers)
        current = api.state
    },
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        await userEvent.click(await canvas.findByRole("button", { name: "Actions for checkout-flow.png" }))
        await userEvent.click(await screen.findByRole("menuitem", { name: "Remove" }))
        await waitFor(() => expect(canvas.queryByRole("list", { name: "References" })).toBeNull())

        await userEvent.click(await screen.findByRole("button", { name: "Undo" }))
        await waitFor(() => expect(canvas.getByRole("button", { name: "Preview checkout-flow.png" })).toBeVisible())
        await expect(current?.posted).toEqual([{ file_id: "f-shot" }])
    },
})

// GIVEN an image reference
// WHEN it is opened THEN the Lightbox shows it
export const ImageOpensTheLightbox = meta.story({
    render: issueAt("refs-lightbox"),
    beforeEach({ msw }) {
        msw.use(...referencesApi([shot, guide]).handlers)
    },
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        await userEvent.click(await canvas.findByRole("button", { name: "Preview checkout-flow.png" }))
        const dialog = await screen.findByRole("dialog", { name: "checkout-flow.png" })
        await waitFor(() => expect(within(dialog).getByRole("img", { name: "checkout-flow.png" })).toBeVisible())
    },
})

// GIVEN another tab changes the references
// THEN this page refetches them without a reload
export const LiveDeltaRefreshesReferences = meta.story({
    render: issueAt("refs-live"),
    beforeEach({ msw }) {
        const api = referencesApi([])
        msw.use(...api.handlers)
        current = api.state
    },
    play: async (context) => {
        await settled(context)
        const { canvas } = context
        await canvas.findByRole("button", { name: "Add link or file" })
        await waitFor(() => expect(liveClient).toBeDefined())
        const state = current
        if (state) state.references = [guide]
        push(1, "references", issue.issue_id)
        await waitFor(() => expect(canvas.getByRole("list", { name: "References" })).toBeVisible())
    },
})

// GIVEN B starts mentioning this issue in another tab
// THEN Mentioned in gains B without a reload
export const MentionedInGainsAnIssueLive = meta.story({
    render: issueAt("mentioned-live"),
    beforeEach({ msw }) {
        mentions = []
        msw.use(
            ...referencesApi([]).handlers,
            http.get(`${ISSUE_PATH}/mentioned-in`, () => HttpResponse.json({ pages: [], issues: mentions, epics: [] })),
        )
    },
    play: async (context) => {
        await settled(context)
        const { canvas } = context
        await canvas.findByRole("button", { name: "Add link or file" })
        await expect(canvas.queryByRole("region", { name: "Mentioned in" })).toBeNull()
        await waitFor(() => expect(liveClient).toBeDefined())

        mentions = [{ issue_id: sampleIssues[3]?.issue_id, key: "MOB-9", title: "Retry double charge" }]
        push(1, "issues", sampleIssues[3]?.issue_id ?? "")
        const section = await canvas.findByRole("region", { name: "Mentioned in" })
        await expect(within(section).getByRole("link", { name: /MOB-9/ })).toBeVisible()
    },
})

// GIVEN @ in a comment
// THEN active members are offered, a disabled member is not, and a stored mention of one shows the name
export const CommentMentionsOfferActiveMembers = meta.story({
    render: issueAt("mentions-comment"),
    beforeEach({ msw }) {
        msw.use(
            ...referencesApi([]).handlers,
            http.get("/api/workspaces/:slug/members", () =>
                HttpResponse.json({ members: [...sampleMembers, formerMember], invitations: [] }),
            ),
            http.get(`${ISSUE_PATH}/comments`, () =>
                HttpResponse.json([
                    { ...sampleComments[0], body: `Asked [[user:${formerMember.user_id}]] first.`, reactions: {} },
                ]),
            ),
        )
    },
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        const feed = await canvas.findByRole("region", { name: "Activity" })
        await waitFor(() => expect(within(feed).getByText(/Ada Lovelace/)).toBeVisible())

        await userEvent.type(await canvas.findByRole("textbox", { name: "Comment" }), "Ping @")
        await waitFor(() => expect(screen.getByRole("option", { name: new RegExp(GRACE?.name ?? "") })).toBeVisible())
        await expect(screen.queryByRole("option", { name: /Ada Lovelace/ })).toBeNull()
        await userEvent.keyboard("{Escape}")
    },
})

// GIVEN an active agent in the workspace
// WHEN the user types @ and part of its name in a comment
// THEN the agent is offered beside the people
export const CommentMentionsOfferAgents = meta.story({
    render: issueAt("mentions-comment-agent"),
    beforeEach({ msw }) {
        msw.use(
            ...referencesApi([]).handlers,
            http.get("/api/workspaces/:slug/members", () =>
                HttpResponse.json({ members: [...sampleMembers, sampleAgent], invitations: [] }),
            ),
        )
    },
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        await userEvent.type(await canvas.findByRole("textbox", { name: "Comment" }), "Ping @")
        await waitFor(() => expect(screen.getByRole("option", { name: new RegExp(sampleAgent.name) })).toBeVisible())
        await expect(screen.getByRole("option", { name: new RegExp(GRACE?.name ?? "") })).toBeVisible()
        await userEvent.keyboard("{Escape}")
    },
})

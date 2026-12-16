import { HttpResponse, http } from "msw"
import { Route } from "@/routes/$workspace/issue.$key"
import { sampleComments, sampleIssue, sampleMembers, sampleUser } from "@/test/sample-data"
import { AppAt, screen as screenParameters } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import type { ReferenceData } from "./references-data"

const issue = sampleIssue
const ISSUE_PATH = "/api/workspaces/:slug/projects/:projectId/issues/:issueId"
const STORAGE_URL = "https://storage.test/put"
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

let mentions: object[] = []

const meta = preview.meta({
    title: "Pages/Issues/Issue references",
    parameters: screenParameters,
    beforeEach({ msw }) {
        msw.use(http.get(`${ISSUE_PATH}/mentioned-in`, () => HttpResponse.json({ pages: [], issues: [], epics: [] })))
    },
})

// GIVEN an issue without references
// THEN only the add affordance shows
export const EmptyShowsOnlyTheAddButton = meta.story({
    render: issueAt("refs-empty"),
    beforeEach({ msw }) {
        msw.use(...referencesApi([]).handlers)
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
})

export const AddedLinkShowsInTheList = meta.story({
    render: issueAt("refs-link"),
    beforeEach({ msw }) {
        msw.use(...referencesApi([]).handlers)
    },
})

// GIVEN a reference summary
// WHEN Enter is pressed THEN it saves; WHEN Esc is pressed THEN the edit is dropped
export const SummaryEnterSavesEscapeCancels = meta.story({
    render: issueAt("refs-summary"),
    beforeEach({ msw }) {
        msw.use(...referencesApi([guide]).handlers)
    },
})

// GIVEN a reference
// WHEN it is removed THEN the toast offers Undo, which restores it
export const RemoveOffersUndo = meta.story({
    render: issueAt("refs-undo"),
    beforeEach({ msw }) {
        msw.use(...referencesApi([shot]).handlers)
    },
})

// GIVEN an image reference
// WHEN it is opened THEN the Lightbox shows it
export const ImageOpensTheLightbox = meta.story({
    render: issueAt("refs-lightbox"),
    beforeEach({ msw }) {
        msw.use(...referencesApi([shot, guide]).handlers)
    },
})

// GIVEN another tab changes the references
// THEN this page refetches them without a reload
export const LiveDeltaRefreshesReferences = meta.story({
    render: issueAt("refs-live"),
    beforeEach({ msw }) {
        msw.use(...referencesApi([]).handlers)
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
})

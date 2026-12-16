import { HttpResponse, http, ws } from "msw"
import { fn } from "storybook/test"
import { Route } from "@/routes/$workspace/issue.$key"
import { sampleIssue, sampleIssues, sampleStatuses, sampleUser } from "@/test/sample-data"
import { AppAt, screen as screenParameters } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import { relationTo, sampleRelations } from "./relation-samples"
import type { RelationsData } from "./relations-data"

const issue = sampleIssue
const duplicateStatus = sampleStatuses[5]
const liveSocket = ws.link("ws://*/api/workspaces/*/ws")
let liveClient: { send: (data: string) => void } | undefined

const viewOf = (relations: RelationsData["relations"]): RelationsData => ({ issue_id: issue.issue_id, relations })

const issueAt = (slug: string) => () => (
    <AppAt
        to={Route.to}
        params={{ workspace: slug, key: "MOB-12" }}
        user={{ ...sampleUser, workspaces: [{ workspace_id: `ws-${slug}`, name: slug, slug, role: "owner" }] }}
    />
)

const relationsUrl = (slug: string) => `/api/workspaces/${slug}/projects/:projectId/issues/:issueId/relations`

const searchResults = (slug: string) =>
    http.get(`/api/workspaces/${slug}/issues`, () =>
        HttpResponse.json(sampleIssues.map((_, index) => relationTo(index, "related").issue)),
    )

const withRelations = (slug: string, relations: RelationsData["relations"]) => ({
    beforeEach: ({ msw }: { msw: { use: (...handlers: never[]) => void } }) => {
        liveClient = undefined
        msw.use(
            http.get(relationsUrl(slug), () => HttpResponse.json(viewOf(relations))) as never,
            liveSocket.addEventListener("connection", ({ client }) => {
                liveClient = client
            }) as never,
        )
    },
})

const pushDelta = (sync_id: number, ...changes: object[]) =>
    liveClient?.send(JSON.stringify({ v: 1, type: "delta", sync_id, changes }))

const meta = preview.meta({ title: "Pages/Issues/Issue relations", parameters: screenParameters })

/** GIVEN no relations THEN no section is shown and the aside shows only the add rows. */
export const NoRelationsHidesTheSection = meta.story({
    render: issueAt("rel-empty"),
    ...withRelations("rel-empty", []),
})

export const ShowsRelationsInSectionAndAside = meta.story({
    render: issueAt("rel-shown"),
    ...withRelations("rel-shown", sampleRelations),
})

const onAdd = fn()

/** GIVEN the aside "Add blocker" WHEN an issue is picked THEN the relation shows live. */
export const AddBlockerFromTheAside = meta.story({
    render: issueAt("rel-add"),
    beforeEach({ msw }) {
        onAdd.mockClear()
        msw.use(
            http.get(relationsUrl("rel-add"), () => HttpResponse.json(viewOf([]))),
            searchResults("rel-add"),
            http.put(`${relationsUrl("rel-add")}/:kind/:otherId`, ({ params }) => {
                onAdd(params.kind, params.otherId)
                return HttpResponse.json(viewOf([relationTo(3, "blocked_by")]))
            }),
        )
    },
})

const onRemove = fn()
const onRestore = fn()

/** GIVEN remove (x) THEN the row disappears and Undo restores it. */
export const RemoveThenUndo = meta.story({
    render: issueAt("rel-remove"),
    beforeEach({ msw }) {
        onRemove.mockClear()
        onRestore.mockClear()
        msw.use(
            http.get(relationsUrl("rel-remove"), () => HttpResponse.json(viewOf([relationTo(3, "blocks")]))),
            http.delete(`${relationsUrl("rel-remove")}/:kind/:otherId`, ({ params }) => {
                onRemove(params.kind, params.otherId)
                return new HttpResponse(null, { status: 204 })
            }),
            http.put(`${relationsUrl("rel-remove")}/:kind/:otherId`, ({ params }) => {
                onRestore(params.kind, params.otherId)
                return HttpResponse.json(viewOf([relationTo(3, "blocks")]))
            }),
        )
    },
})

/** GIVEN Mark as duplicate WHEN confirmed THEN the status shows Duplicate. */
export const MarkAsDuplicateSetsTheStatus = meta.story({
    render: issueAt("rel-duplicate"),
    beforeEach({ msw }) {
        msw.use(
            http.get(relationsUrl("rel-duplicate"), () => HttpResponse.json(viewOf([]))),
            searchResults("rel-duplicate"),
            http.put(`${relationsUrl("rel-duplicate")}/:kind/:otherId`, () => {
                pushDelta(1, {
                    model: "issues",
                    id: issue.issue_id,
                    action: "U",
                    data: { ...issue, status_id: duplicateStatus?.status_id },
                })
                return HttpResponse.json(viewOf([relationTo(3, "duplicate_of")]))
            }),
            liveSocket.addEventListener("connection", ({ client }) => {
                liveClient = client
            }),
        )
    },
})

/** GIVEN a relation added in another tab THEN this page shows it live. */
export const RelationAddedElsewhereShowsLive = meta.story({
    render: issueAt("rel-live"),
    ...withRelations("rel-live", []),
})

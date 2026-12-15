import type { StoryContext } from "@storybook/react-vite"
import { HttpResponse, http, ws } from "msw"
import { expect, fn, screen, waitFor } from "storybook/test"
import { Route } from "@/routes/$workspace/issue.$key"
import { sampleIssue, sampleIssues, sampleStatuses, sampleUser } from "@/test/sample-data"
import { AppAt, screen as screenParameters, settled } from "@/test/screen-story"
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

async function openProperties({ canvas, userEvent }: Pick<StoryContext, "canvas" | "userEvent">) {
    const toggle = await canvas.findByRole("button", { name: /^Properties/, expanded: false }).catch(() => null)
    if (toggle?.offsetParent) await userEvent.click(toggle)
}

const meta = preview.meta({ title: "Pages/Issues/Issue relations", parameters: screenParameters })

/** GIVEN no relations THEN no section is shown and the aside shows only the add rows. */
export const NoRelationsHidesTheSection = meta.story({
    render: issueAt("rel-empty"),
    ...withRelations("rel-empty", []),
    play: async (context) => {
        await settled(context)
        await openProperties(context)
        await expect(await context.canvas.findByRole("button", { name: "Add blocker" })).toBeVisible()
        await expect(context.canvas.queryByRole("button", { name: "Relations" })).toBeNull()
    },
})

export const ShowsRelationsInSectionAndAside = meta.story({
    render: issueAt("rel-shown"),
    ...withRelations("rel-shown", sampleRelations),
    play: async (context) => {
        await settled(context)
        await openProperties(context)
        await expect(await context.canvas.findByRole("button", { name: "Relations" })).toBeVisible()
        await expect(await context.canvas.findByRole("group", { name: "Blocked by" })).toBeVisible()
        await expect(context.canvas.getAllByRole("heading", { name: "Blocked by" }).length).toBeGreaterThan(0)
    },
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
    play: async (context) => {
        await settled(context)
        await openProperties(context)
        await context.userEvent.click(await context.canvas.findByRole("button", { name: "Add blocker" }))
        await context.userEvent.click(await screen.findByRole("option", { name: /^MOB-9 / }))
        await expect(await context.canvas.findByRole("button", { name: "Relations" })).toBeVisible()
        await expect(onAdd).toHaveBeenCalledWith("blocked_by", sampleIssues[3]?.issue_id)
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
    play: async (context) => {
        await settled(context)
        const { canvas, userEvent } = context
        await userEvent.click(await canvas.findByRole("button", { name: /^Remove MOB-9 from Blocks$/ }))
        await waitFor(() => expect(canvas.queryByRole("button", { name: "Relations" })).toBeNull())
        await expect(onRemove).toHaveBeenCalledWith("blocks", sampleIssues[3]?.issue_id)

        await userEvent.click(await screen.findByRole("button", { name: "Undo" }))
        await waitFor(() => expect(canvas.getByRole("group", { name: "Blocks" })).toBeVisible())
        await expect(onRestore).toHaveBeenCalledWith("blocks", sampleIssues[3]?.issue_id)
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
    play: async (context) => {
        await settled(context)
        await openProperties(context)
        await context.userEvent.click(await context.canvas.findByRole("button", { name: "Mark as duplicate" }))
        await context.userEvent.click(await screen.findByRole("option", { name: /^MOB-9 / }))
        await expect(await context.canvas.findByRole("button", { name: /^Duplicate/ })).toBeVisible()
        await expect(await context.canvas.findByRole("group", { name: "Duplicate of" })).toBeVisible()
    },
})

/** GIVEN a relation added in another tab THEN this page shows it live. */
export const RelationAddedElsewhereShowsLive = meta.story({
    render: issueAt("rel-live"),
    ...withRelations("rel-live", []),
    play: async (context) => {
        await settled(context)
        await openProperties(context)
        await expect(await context.canvas.findByRole("button", { name: "Add blocker" })).toBeVisible()
        await waitFor(() => expect(liveClient).toBeDefined())
        pushDelta(1, {
            model: "issue_relations",
            id: issue.issue_id,
            action: "U",
            data: viewOf([relationTo(3, "related")]),
        })
        await expect(await context.canvas.findByRole("group", { name: "Related" })).toBeVisible()
    },
})

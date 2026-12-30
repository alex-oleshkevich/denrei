import { HttpResponse, http, type RequestHandler } from "msw"
import type { BoardItem, BoardSave } from "@/features/plans/board/board-data"
import { applySave } from "@/features/plans/board/board-merge"
import { SAMPLE_IMAGE_ID, sampleBoard } from "@/features/plans/board/board-sample"
import type { Mockup } from "@/features/plans/design/design-types"
import { samplePlan } from "@/features/plans/plans-sample"
import { sampleIssues } from "./sample-data"
import { mockUploads } from "./session-handlers"

const BOARD_PATH = "/api/workspaces/:slug/plans/:plan_id/board"
const NOT_FOUND = 404
const SERVER_ERROR = 500
const SEARCH_LIMIT = 8

const SAMPLE_MAP = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
<rect width="640" height="360" fill="#dfe8dc"/><path d="M0 250C140 210 220 300 360 240S560 180 640 210V360H0Z" fill="#b9d3e6"/>
<g stroke="#fff" stroke-width="14" fill="none"><path d="M60 0V360M300 0V360M0 110H640M480 0V360"/></g>
<g fill="#c0392b" fill-opacity=".35"><circle cx="190" cy="150" r="70"/><circle cx="420" cy="90" r="50"/></g>
<path d="M60 330V110H300V240H480V40" stroke="#4457c4" stroke-width="6" fill="none" stroke-dasharray="14 10"/></svg>`

const toDataUrl = (svg: string) => `data:image/svg+xml,${encodeURIComponent(svg)}`

export type MockPlanBoardOptions = {
    boards?: Record<string, readonly BoardItem[]>
    /** Every change of the board answers with a server error. */
    failsToSave?: boolean
    record?: (change: BoardSave) => void
}

/** The mocked screens live in other handlers, so the board reaches them with requests. */
const screenRequest = (slug: unknown, mockup_id: string, method = "GET", action = "") =>
    fetch(`/api/workspaces/${slug}/mockups/${mockup_id}${action}`, { method })

/** The screens that a change names, each with its look. */
async function looksOf(slug: unknown, items: readonly BoardItem[]) {
    const looks = new Map<string, string | undefined>()
    for (const { plan_item_id, mockup_id } of items) {
        const reply = mockup_id ? await screenRequest(slug, mockup_id) : undefined
        if (reply?.ok) looks.set(plan_item_id, ((await reply.json()) as Mockup).look)
    }
    return looks
}

/** Boards that live in memory, so what a person draws stays while the story is open. */
export function mockPlanBoard({ boards: initial, failsToSave, record }: MockPlanBoardOptions = {}): RequestHandler[] {
    const boards = new Map<string, readonly BoardItem[]>(
        Object.entries(initial ?? { [samplePlan.plan_id]: sampleBoard }),
    )

    return [
        http.get(BOARD_PATH, ({ params }) => HttpResponse.json(boards.get(String(params.plan_id)) ?? [])),
        http.patch(BOARD_PATH, async ({ params, request }) => {
            const change = (await request.json()) as BoardSave
            record?.(change)
            if (failsToSave)
                return HttpResponse.json({ message: "Could not save the board. Try again." }, { status: SERVER_ERROR })
            const plan_id = String(params.plan_id)
            const before = boards.get(plan_id) ?? []
            const looks = await looksOf(params.slug, applySave(before, change).removed)
            const isChanged = (id: string) =>
                looks.has(id) && looks.get(id) !== change.was.find(({ plan_item_id }) => plan_item_id === id)?.look
            const changed = change.is_undo ? change.remove.filter(isChanged) : []
            const remove = change.remove.filter((id) => !changed.includes(id))
            const { items, kept, removed } = applySave(before, { ...change, remove })
            boards.set(plan_id, items)
            for (const { mockup_id } of removed) if (mockup_id) await screenRequest(params.slug, mockup_id, "DELETE")
            if (change.is_undo)
                for (const { mockup_id } of change.upsert)
                    if (mockup_id) await screenRequest(params.slug, mockup_id, "POST", "/restore")
            return HttpResponse.json({
                sync_id: 0,
                kept: [...kept, ...changed],
                removed: removed.map((item) => ({ ...item, look: looks.get(item.plan_item_id) })),
            })
        }),
        http.get("/api/workspaces/:slug/files/:file_id", ({ params: { file_id } }) => {
            if (file_id === "file-gone") return HttpResponse.json({ message: "Not found" }, { status: NOT_FOUND })
            if (file_id !== SAMPLE_IMAGE_ID) return undefined
            const url = toDataUrl(SAMPLE_MAP)
            return HttpResponse.json({ file_id, name: "dead-zones.svg", mime: "image/svg+xml", size: 1, url })
        }),
        http.get("/api/workspaces/:slug/search", ({ request }) => {
            const query = new URL(request.url).searchParams.get("q")?.toLowerCase() ?? ""
            const issues = sampleIssues
                .map(({ issue_id, number, title }) => ({ issue_id, key: `MOB-${number}`, title }))
                .filter(({ key, title }) => `${key} ${title}`.toLowerCase().includes(query))
                .slice(0, SEARCH_LIMIT)
            return HttpResponse.json({ issues, epics: [], releases: [], pages: [], sessions: [] })
        }),
        ...mockUploads(),
    ]
}

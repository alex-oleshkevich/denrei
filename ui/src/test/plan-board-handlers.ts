import { HttpResponse, http, type RequestHandler } from "msw"
import type { BoardItem, BoardSave } from "@/features/plans/board/board-data"
import { applySave } from "@/features/plans/board/board-merge"
import { SAMPLE_IMAGE_ID, sampleBoard } from "@/features/plans/board/board-sample"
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
            const { items, kept, removed } = applySave(boards.get(plan_id) ?? [], change)
            boards.set(plan_id, items)
            return HttpResponse.json({ sync_id: 0, kept, removed })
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

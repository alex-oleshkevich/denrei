import { HttpResponse, http } from "msw"
import type { PlanReply, UndoneReply } from "@/features/plans/plans-data"

const REPLIES_PATH = "/api/workspaces/:slug/plans/:plan_id/replies"
const NOT_FOUND = 404

export function mockPlanReplies(replies: readonly PlanReply[]) {
    let undoable = [...replies]

    return [
        http.get(REPLIES_PATH, () => HttpResponse.json(undoable)),
        http.post(`${REPLIES_PATH}/:change_id/undo`, ({ params }) => {
            const rest = undoable.filter(({ change_id }) => change_id !== params.change_id)
            if (rest.length === undoable.length)
                return HttpResponse.json({ message: "Not found" }, { status: NOT_FOUND })
            undoable = rest
            const undone: UndoneReply = {
                kept: ["Show the map without a connection"],
                has_kept_changes: true,
                has_kept_created: false,
            }

            return HttpResponse.json(undone)
        }),
    ]
}

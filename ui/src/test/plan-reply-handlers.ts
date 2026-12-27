import { HttpResponse, http } from "msw"
import type { UndoneReply } from "@/features/plans/plans-data"

const REPLIES_PATH = "/api/workspaces/:slug/plans/:plan_id/replies"

export function mockPlanReplies(entryIds: readonly string[]) {
    let undoable = [...entryIds]

    return [
        http.get(REPLIES_PATH, () => HttpResponse.json(undoable)),
        http.post(`${REPLIES_PATH}/:entry_id/undo`, ({ params }) => {
            undoable = undoable.filter((entryId) => entryId !== params.entry_id)
            const undone: UndoneReply = {
                kept: ["Show the map without a connection"],
                has_kept_changes: true,
                has_kept_created: false,
            }

            return HttpResponse.json(undone)
        }),
    ]
}

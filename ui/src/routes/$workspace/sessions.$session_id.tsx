import { createFileRoute } from "@tanstack/react-router"
import { parseSessionPageSearch, SessionPage } from "@/features/sessions"

export const Route = createFileRoute("/$workspace/sessions/$session_id")({
    validateSearch: parseSessionPageSearch,
    component: SessionRoute,
})

function SessionRoute() {
    const { workspace, session_id } = Route.useParams()
    return <SessionPage workspace={workspace} sessionId={session_id} />
}

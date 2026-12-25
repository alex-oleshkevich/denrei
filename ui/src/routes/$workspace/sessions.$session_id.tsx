import { createFileRoute } from "@tanstack/react-router"
import { SessionPage } from "@/features/sessions"

export const Route = createFileRoute("/$workspace/sessions/$session_id")({
    staticData: { scrollsInside: true, hidesBottomNav: true },
    component: SessionRoute,
})

function SessionRoute() {
    const { workspace, session_id } = Route.useParams()
    return <SessionPage workspace={workspace} sessionId={session_id} />
}

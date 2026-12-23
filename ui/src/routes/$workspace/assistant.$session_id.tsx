import { createFileRoute } from "@tanstack/react-router"
import { SessionPage } from "@/features/sessions"

export const Route = createFileRoute("/$workspace/assistant/$session_id")({
    component: AssistantChatRoute,
})

function AssistantChatRoute() {
    const { workspace, session_id } = Route.useParams()
    return <SessionPage workspace={workspace} sessionId={session_id} area="assistant" />
}

import { createFileRoute } from "@tanstack/react-router"
import { AssistantChatPage } from "@/features/assistant"

export const Route = createFileRoute("/$workspace/assistant/$session_id")({
    staticData: { scrollsInside: true, hidesBottomNav: true },
    component: AssistantChatRoute,
})

function AssistantChatRoute() {
    const { workspace, session_id } = Route.useParams()
    return <AssistantChatPage workspace={workspace} sessionId={session_id} />
}

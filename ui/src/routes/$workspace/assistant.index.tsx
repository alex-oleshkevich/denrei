import { createFileRoute } from "@tanstack/react-router"
import { AssistantPage } from "@/features/assistant"

export const Route = createFileRoute("/$workspace/assistant/")({
    staticData: { title: "Assistant", scrollsInside: true, hidesBottomNav: true },
    component: AssistantRoute,
})

function AssistantRoute() {
    const { workspace } = Route.useParams()
    return <AssistantPage key={workspace} workspace={workspace} />
}

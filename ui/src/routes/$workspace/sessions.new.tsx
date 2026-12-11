import { createFileRoute } from "@tanstack/react-router"
import { NewSessionPage } from "@/features/sessions"

export const Route = createFileRoute("/$workspace/sessions/new")({
    component: NewSessionRoute,
})

function NewSessionRoute() {
    const { workspace } = Route.useParams()
    return <NewSessionPage workspace={workspace} />
}

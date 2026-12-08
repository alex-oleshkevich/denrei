import { createFileRoute } from "@tanstack/react-router"
import { EpicPage } from "@/features/epics"

export const Route = createFileRoute("/$workspace/projects/$key/epics/$epic_id")({
    component: EpicRoute,
})

function EpicRoute() {
    const { workspace, key, epic_id } = Route.useParams()
    return <EpicPage workspace={workspace} projectKey={key} epic_id={epic_id} />
}

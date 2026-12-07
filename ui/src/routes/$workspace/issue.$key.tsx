import { createFileRoute } from "@tanstack/react-router"
import { IssuePage } from "@/features/issues"

export const Route = createFileRoute("/$workspace/issue/$key")({
    component: IssueRoute,
})

function IssueRoute() {
    const { workspace, key } = Route.useParams()
    const { user, workspace: membership } = Route.useRouteContext()
    return <IssuePage workspace={workspace} issueKey={key} viewer={{ user_id: user.user_id, role: membership.role }} />
}

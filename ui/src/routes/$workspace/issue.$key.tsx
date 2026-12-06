import { createFileRoute } from "@tanstack/react-router"
import { IssuePage } from "@/features/issues"

export const Route = createFileRoute("/$workspace/issue/$key")({
    component: IssueRoute,
})

function IssueRoute() {
    const { workspace, key } = Route.useParams()
    return <IssuePage workspace={workspace} issueKey={key} />
}

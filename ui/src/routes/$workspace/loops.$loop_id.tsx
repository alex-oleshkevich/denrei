import { createFileRoute } from "@tanstack/react-router"
import { LoopPage, parseLoopSearch } from "@/features/loops"

export const Route = createFileRoute("/$workspace/loops/$loop_id")({
    staticData: { title: "Loop", scrollsInside: true },
    validateSearch: parseLoopSearch,
    component: LoopRoute,
})

function LoopRoute() {
    const { workspace, loop_id } = Route.useParams()
    const { user, workspace: membership } = Route.useRouteContext()
    const search = Route.useSearch()
    const navigate = Route.useNavigate()
    return (
        <LoopPage
            workspace={workspace}
            loopId={loop_id}
            viewer={{ user_id: user.user_id, role: membership.role }}
            search={search}
            onSearchChange={(next) => navigate({ to: ".", search: next, replace: true })}
        />
    )
}

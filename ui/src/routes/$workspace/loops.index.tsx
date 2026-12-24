import { createFileRoute } from "@tanstack/react-router"
import { LoopsPage, parseLoopsSearch } from "@/features/loops"

export const Route = createFileRoute("/$workspace/loops/")({
    staticData: { title: "Loops", scrollsInside: true, createCommand: "new-loop" },
    validateSearch: parseLoopsSearch,
    component: LoopsRoute,
})

function LoopsRoute() {
    const { workspace } = Route.useParams()
    const { user, workspace: membership } = Route.useRouteContext()
    const search = Route.useSearch()
    const navigate = Route.useNavigate()
    return (
        <LoopsPage
            workspace={workspace}
            viewer={{ user_id: user.user_id, role: membership.role }}
            search={search}
            onSearchChange={(next) => navigate({ to: ".", search: next, replace: true })}
        />
    )
}

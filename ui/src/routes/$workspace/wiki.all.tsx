import { createFileRoute } from "@tanstack/react-router"
import { HomePages, parsePagesSearch } from "@/features/pages"

export const Route = createFileRoute("/$workspace/wiki/all")({
    validateSearch: parsePagesSearch,
    component: WikiAllRoute,
})

function WikiAllRoute() {
    const { workspace } = Route.useParams()
    const search = Route.useSearch()
    const navigate = Route.useNavigate()
    const { user } = Route.useRouteContext()
    return (
        <HomePages
            workspace={workspace}
            viewerId={user.user_id}
            search={search}
            onSearchChange={(next) => navigate({ to: ".", search: next, replace: true })}
        />
    )
}

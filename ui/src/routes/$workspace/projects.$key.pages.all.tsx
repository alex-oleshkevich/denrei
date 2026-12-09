import { createFileRoute } from "@tanstack/react-router"
import { HomePages, parsePagesSearch } from "@/features/pages"

export const Route = createFileRoute("/$workspace/projects/$key/pages/all")({
    validateSearch: parsePagesSearch,
    component: ProjectPagesAllRoute,
})

function ProjectPagesAllRoute() {
    const { workspace, key } = Route.useParams()
    const search = Route.useSearch()
    const navigate = Route.useNavigate()
    return (
        <HomePages
            workspace={workspace}
            projectKey={key}
            search={search}
            onSearchChange={(next) => navigate({ search: next })}
        />
    )
}

import { createFileRoute } from "@tanstack/react-router"
import { parseSessionsSearch, SessionsPage } from "@/features/sessions"

export const Route = createFileRoute("/$workspace/projects/$key/sessions/")({
    validateSearch: parseSessionsSearch,
    component: ProjectSessionsRoute,
})

function ProjectSessionsRoute() {
    const { workspace, key } = Route.useParams()
    const search = Route.useSearch()
    const navigate = Route.useNavigate()
    return (
        <SessionsPage
            workspace={workspace}
            projectKey={key}
            search={search}
            onSearchChange={(next) => navigate({ to: ".", search: next, replace: true })}
        />
    )
}

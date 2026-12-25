import { createFileRoute } from "@tanstack/react-router"
import { parseSessionsSearch, SessionsPage } from "@/features/sessions"
import { useDocumentTitle } from "@/lib/document-title"

export const Route = createFileRoute("/$workspace/projects/$key/sessions/")({
    staticData: { scrollsInside: true, createCommand: "new-session" },
    validateSearch: parseSessionsSearch,
    component: ProjectSessionsRoute,
})

function ProjectSessionsRoute() {
    const { workspace, key: routeKey } = Route.useParams()
    const key = routeKey.toUpperCase()
    useDocumentTitle(["Sessions", key])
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

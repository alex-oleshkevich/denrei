import { createFileRoute } from "@tanstack/react-router"
import { parseSessionsSearch, SessionsPage } from "@/features/sessions"

export const Route = createFileRoute("/$workspace/sessions/")({
    staticData: { title: "Sessions", scrollsInside: true, createCommand: "new-session" },
    validateSearch: parseSessionsSearch,
    component: SessionsRoute,
})

function SessionsRoute() {
    const { workspace } = Route.useParams()
    const search = Route.useSearch()
    const navigate = Route.useNavigate()
    return (
        <SessionsPage
            workspace={workspace}
            search={search}
            onSearchChange={(next) => navigate({ to: ".", search: next, replace: true })}
        />
    )
}

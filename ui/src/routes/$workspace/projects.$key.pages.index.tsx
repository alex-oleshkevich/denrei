import { createFileRoute } from "@tanstack/react-router"
import { HomePages, parsePagesSearch } from "@/features/pages"
import { useDocumentTitle } from "@/lib/document-title"

export const Route = createFileRoute("/$workspace/projects/$key/pages/")({
    validateSearch: parsePagesSearch,
    component: ProjectPagesIndexRoute,
})

function ProjectPagesIndexRoute() {
    const { workspace, key } = Route.useParams()
    useDocumentTitle(["Pages", key])
    const search = Route.useSearch()
    const navigate = Route.useNavigate()
    const { user } = Route.useRouteContext()
    return (
        <HomePages
            workspace={workspace}
            projectKey={key}
            viewerId={user.user_id}
            search={search}
            onSearchChange={(next) => navigate({ to: ".", search: next, replace: true })}
        />
    )
}

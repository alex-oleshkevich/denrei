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
    return <HomePages workspace={workspace} search={search} onSearchChange={(next) => navigate({ search: next })} />
}

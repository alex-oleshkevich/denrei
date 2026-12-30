import { createFileRoute } from "@tanstack/react-router"
import { MockupsPage } from "@/features/plans/design/mockups/MockupsPage"
import { parseMockupsSearch } from "@/features/plans/design/mockups/mockups-search"

export const Route = createFileRoute("/$workspace/mockups/")({
    staticData: { title: "Mockups", scrollsInside: true, createCommand: "new-mockup" },
    validateSearch: parseMockupsSearch,
    component: MockupsRoute,
})

function MockupsRoute() {
    const { workspace } = Route.useParams()
    const search = Route.useSearch()
    const navigate = Route.useNavigate()
    return (
        <MockupsPage
            workspace={workspace}
            search={search}
            onSearchChange={(next) => navigate({ to: ".", search: next, replace: true })}
        />
    )
}

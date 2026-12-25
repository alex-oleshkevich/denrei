import { createFileRoute } from "@tanstack/react-router"
import { OverviewPage } from "@/features/overview"
import { ShellHeader } from "@/layouts/PanelLayout"

type OverviewSearch = { project?: string }

export const Route = createFileRoute("/$workspace/")({
    staticData: { title: "Overview" },
    validateSearch: (search): OverviewSearch => ({
        project: typeof search.project === "string" && search.project !== "" ? search.project : undefined,
    }),
    component: OverviewRoute,
})

function OverviewRoute() {
    const { workspace } = Route.useRouteContext()
    const { project } = Route.useSearch()
    const navigate = Route.useNavigate()
    return (
        <>
            <ShellHeader crumbs={[{ label: "Overview" }]} />
            <OverviewPage
                workspace={workspace.slug}
                project={project}
                onProjectChange={(next) => navigate({ search: { project: next } })}
            />
        </>
    )
}

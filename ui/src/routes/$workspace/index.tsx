import { createFileRoute } from "@tanstack/react-router"
import { type Day, OverviewPage } from "@/features/overview"
import { ShellHeader } from "@/layouts/PanelLayout"

type OverviewSearch = { project?: string; day?: Exclude<Day, "normal"> }

export const Route = createFileRoute("/$workspace/")({
    staticData: { title: "Overview" },
    validateSearch: (search): OverviewSearch => ({
        project: typeof search.project === "string" && search.project !== "" ? search.project : undefined,
        day: search.day === "release" || search.day === "quiet" ? search.day : undefined,
    }),
    component: OverviewRoute,
})

function OverviewRoute() {
    const { workspace } = Route.useRouteContext()
    const { project, day = "normal" } = Route.useSearch()
    const navigate = Route.useNavigate()
    return (
        <>
            <ShellHeader crumbs={[{ label: "Overview" }]} />
            <OverviewPage
                workspace={workspace.slug}
                project={project}
                day={day}
                onProjectChange={(next) => navigate({ search: (search) => ({ ...search, project: next }) })}
                onDayChange={(next) =>
                    navigate({ search: (search) => ({ ...search, day: next === "normal" ? undefined : next }) })
                }
            />
        </>
    )
}

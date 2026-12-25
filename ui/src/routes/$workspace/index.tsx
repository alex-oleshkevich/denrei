import { createFileRoute } from "@tanstack/react-router"
import { OverviewPage, parseOverviewSearch } from "@/features/overview"
import { ShellHeader } from "@/layouts/PanelLayout"

export const Route = createFileRoute("/$workspace/")({
    staticData: { title: "Overview" },
    validateSearch: parseOverviewSearch,
    component: OverviewRoute,
})

function OverviewRoute() {
    const { workspace } = Route.useRouteContext()
    const { day = "normal" } = Route.useSearch()
    const navigate = Route.useNavigate()
    return (
        <>
            <ShellHeader crumbs={[{ label: "Overview" }]} />
            <OverviewPage
                workspace={workspace.slug}
                day={day}
                onDayChange={(next) => navigate({ search: { day: next === "normal" ? undefined : next } })}
            />
        </>
    )
}

import { createFileRoute } from "@tanstack/react-router"
import { OverviewPage } from "@/features/overview"
import { ShellHeader } from "@/layouts/PanelLayout"

export const Route = createFileRoute("/$workspace/")({
    staticData: { title: "Overview" },
    component: OverviewRoute,
})

function OverviewRoute() {
    const { user, workspace } = Route.useRouteContext()
    return (
        <OverviewPage
            workspace={workspace.slug}
            viewer={{ user_id: user.user_id, role: workspace.role }}
            renderHeader={(actions) => <ShellHeader crumbs={[{ label: "Overview" }]} actions={actions} />}
        />
    )
}

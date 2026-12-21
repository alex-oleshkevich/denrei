import { SettingsTitle } from "@denrei/kit/components/app/settings/layout"
import { createFileRoute } from "@tanstack/react-router"
import { useWorkspaceSettings, WorkspaceSection } from "@/features/settings"
import { SettingsPage } from "@/layouts/SettingsLayout"

export const Route = createFileRoute("/$workspace/settings/workspace")({
    staticData: { title: "Workspace · Settings" },
    component: WorkspaceRoute,
})

function WorkspaceRoute() {
    const { workspace } = Route.useParams()
    const settings = useWorkspaceSettings(workspace)

    return (
        <SettingsPage>
            <SettingsTitle title="Workspace" description="The clock loops run on and how long sessions stay open." />
            <WorkspaceSection {...settings} />
        </SettingsPage>
    )
}

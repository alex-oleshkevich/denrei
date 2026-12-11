import { SettingsTitle } from "@denrei/kit/components/app/settings/layout"
import { createFileRoute } from "@tanstack/react-router"
import { useWorkspaceSettings, WorkspaceSection } from "@/features/settings"
import { SettingsPage } from "@/layouts/SettingsLayout"

export const Route = createFileRoute("/$workspace/settings/workspace")({
    component: WorkspaceRoute,
})

function WorkspaceRoute() {
    const { workspace } = Route.useParams()
    const settings = useWorkspaceSettings(workspace)

    return (
        <SettingsPage>
            <SettingsTitle title="Workspace" description="The workspace's name and URL will be edited here." />
            <WorkspaceSection {...settings} />
        </SettingsPage>
    )
}

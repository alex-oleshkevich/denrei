import { createFileRoute } from "@tanstack/react-router"
import { SettingsTitle } from "@/components/app/settings/layout"
import { SettingsPage } from "@/layouts/SettingsLayout"

export const Route = createFileRoute("/$workspace_/settings/workspace")({
    component: () => (
        <SettingsPage>
            <SettingsTitle title="Workspace" description="The workspace's name and URL will be edited here." />
        </SettingsPage>
    ),
})

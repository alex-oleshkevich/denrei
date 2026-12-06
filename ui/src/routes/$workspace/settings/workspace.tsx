import { SettingsTitle } from "@denrei/kit/components/app/settings/layout"
import { createFileRoute } from "@tanstack/react-router"
import { SettingsPage } from "@/layouts/SettingsLayout"

export const Route = createFileRoute("/$workspace/settings/workspace")({
    component: () => (
        <SettingsPage>
            <SettingsTitle title="Workspace" description="The workspace's name and URL will be edited here." />
        </SettingsPage>
    ),
})

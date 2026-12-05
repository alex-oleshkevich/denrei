import { createFileRoute } from "@tanstack/react-router"
import { SettingsTitle } from "@/components/app/settings/layout"
import { SettingsPage } from "@/layouts/SettingsLayout"

export const Route = createFileRoute("/$workspace_/settings/members")({
    component: () => (
        <SettingsPage>
            <SettingsTitle
                title="Members"
                description="Who belongs to this workspace, and their roles, will show up here."
            />
        </SettingsPage>
    ),
})

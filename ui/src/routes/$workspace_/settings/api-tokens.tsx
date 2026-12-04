import { createFileRoute } from "@tanstack/react-router"
import { SettingsTitle } from "@/components/app/settings-layout"
import { SettingsPage } from "@/layouts/SettingsLayout"

export const Route = createFileRoute("/$workspace_/settings/api-tokens")({
    component: () => (
        <SettingsPage>
            <SettingsTitle title="API tokens" description="Tokens for agents and scripts will be managed here." />
        </SettingsPage>
    ),
})

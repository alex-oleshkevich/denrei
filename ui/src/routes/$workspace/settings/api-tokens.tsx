import { SettingsTitle } from "@denrei/kit/components/app/settings/layout"
import { createFileRoute } from "@tanstack/react-router"
import { SettingsPage } from "@/layouts/SettingsLayout"

export const Route = createFileRoute("/$workspace/settings/api-tokens")({
    component: () => (
        <SettingsPage>
            <SettingsTitle title="API tokens" description="Tokens for agents and scripts will be managed here." />
        </SettingsPage>
    ),
})

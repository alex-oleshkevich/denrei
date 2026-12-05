import { createFileRoute } from "@tanstack/react-router"
import { SettingsTitle } from "@/components/app/settings/layout"
import { SettingsPage } from "@/layouts/SettingsLayout"

export const Route = createFileRoute("/$workspace_/settings/profile")({
    component: () => (
        <SettingsPage>
            <SettingsTitle title="Profile" description="Your name, email and password will be edited here." />
        </SettingsPage>
    ),
})

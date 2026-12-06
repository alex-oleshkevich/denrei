import { SettingsTitle } from "@denrei/kit/components/app/settings/layout"
import { createFileRoute } from "@tanstack/react-router"
import { SettingsPage } from "@/layouts/SettingsLayout"

export const Route = createFileRoute("/$workspace/settings/profile")({
    component: () => (
        <SettingsPage>
            <SettingsTitle title="Profile" description="Your name, email and password will be edited here." />
        </SettingsPage>
    ),
})

import { SettingsBox, SettingsRow, SettingsTitle } from "@denrei/kit/components/app/settings/layout"
import { createFileRoute, Link, Outlet } from "@tanstack/react-router"
import { GitFork } from "lucide-react"
import { SettingsPage } from "@/layouts/SettingsLayout"

export const Route = createFileRoute("/$workspace/settings/integrations")({
    staticData: { title: "Integrations · Settings" },
    component: IntegrationsRoute,
})

function IntegrationsRoute() {
    const { workspace } = Route.useParams()

    return (
        <SettingsPage>
            <SettingsTitle title="Integrations" />
            <SettingsBox>
                <SettingsRow
                    icon={<GitFork />}
                    title="GitHub"
                    render={<Link to="/$workspace/settings/integrations/github" params={{ workspace }} />}
                />
            </SettingsBox>
            <Outlet />
        </SettingsPage>
    )
}

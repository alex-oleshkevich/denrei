import { SettingsBox, SettingsRow, SettingsTitle } from "@denrei/kit/components/app/settings/layout"
import { createFileRoute, Link } from "@tanstack/react-router"
import { GitFork } from "lucide-react"
import { SettingsPage } from "@/layouts/SettingsLayout"

export const Route = createFileRoute("/$workspace/settings/integrations/")({
    staticData: { title: "Integrations · Settings" },
    component: IntegrationsRoute,
})

function IntegrationsRoute() {
    const { workspace } = Route.useParams()

    return (
        <SettingsPage>
            <SettingsTitle title="Integrations" description="Tools this workspace connects to." />
            <SettingsBox>
                <SettingsRow
                    icon={<GitFork />}
                    title="GitHub"
                    description="Pull requests and CI checks on issues."
                    render={<Link to="/$workspace/settings/integrations/github" params={{ workspace }} />}
                />
            </SettingsBox>
        </SettingsPage>
    )
}

import { SettingsTitle } from "@denrei/kit/components/app/settings/layout"
import { createFileRoute } from "@tanstack/react-router"
import { GithubSection, useGithub } from "@/features/settings"
import { SettingsPage } from "@/layouts/SettingsLayout"

export const Route = createFileRoute("/$workspace/settings/integrations/github")({
    staticData: { title: "GitHub · Settings" },
    component: GithubRoute,
})

function GithubRoute() {
    const { workspace } = Route.useParams()
    const { config } = Route.useRouteContext()

    return (
        <SettingsPage>
            <SettingsTitle title="GitHub" />
            <GithubSection
                isConfigured={config.github_app_configured}
                {...useGithub(workspace, config.github_app_configured)}
            />
        </SettingsPage>
    )
}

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
    const github = useGithub(workspace)

    return (
        <SettingsPage>
            <SettingsTitle title="GitHub" />
            <GithubSection {...github} />
        </SettingsPage>
    )
}

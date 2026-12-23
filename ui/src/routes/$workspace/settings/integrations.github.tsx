import { createFileRoute } from "@tanstack/react-router"
import { GithubSection, useGithub } from "@/features/settings"
import { SettingsDialog } from "@/layouts/SettingsLayout"

export const Route = createFileRoute("/$workspace/settings/integrations/github")({
    staticData: { title: "GitHub · Settings" },
    component: GithubRoute,
})

function GithubRoute() {
    const { workspace } = Route.useParams()
    const github = useGithub(workspace)

    return (
        <SettingsDialog title="GitHub">
            <GithubSection {...github} />
        </SettingsDialog>
    )
}

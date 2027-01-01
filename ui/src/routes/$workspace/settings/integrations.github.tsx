import { createFileRoute } from "@tanstack/react-router"
import { GithubSection, useGithub } from "@/features/settings"
import { SettingsDialog } from "@/layouts/SettingsLayout"
import { MANAGER_ROLES } from "@/lib/roles"

export const Route = createFileRoute("/$workspace/settings/integrations/github")({
    staticData: { title: "GitHub · Settings" },
    component: GithubRoute,
})

function GithubRoute() {
    const { workspace } = Route.useParams()
    const { role } = Route.useRouteContext().workspace
    const github = useGithub(workspace)
    const canLinkRepositories =
        MANAGER_ROLES.includes(role) &&
        github.isConfigured &&
        github.accounts.some((account) => account.state === "active")

    return (
        <SettingsDialog
            title="GitHub"
            description={
                canLinkRepositories
                    ? "To give agents access, choose a project under Settings → Projects, then use Add repository."
                    : undefined
            }
        >
            <GithubSection {...github} />
        </SettingsDialog>
    )
}

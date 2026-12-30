import { createFileRoute, Link } from "@tanstack/react-router"
import { useWorkspaceProjects } from "@/features/projects"
import { ProjectSecrets } from "@/features/settings/secrets/SecretSettings"
import { SettingsDialog } from "@/layouts/SettingsLayout"
import { MANAGER_ROLES } from "@/lib/roles"

export const Route = createFileRoute("/$workspace/settings/projects/$key/secrets")({
    staticData: { title: "Secrets · Settings" },
    validateSearch: (search: Record<string, unknown>): { add?: boolean } => ({ add: search.add === true }),
    component: SecretsRoute,
})

function SecretsRoute() {
    const { workspace, key } = Route.useParams()
    const { user } = Route.useRouteContext()
    const { add } = Route.useSearch()
    const navigate = Route.useNavigate()
    const { projects } = useWorkspaceProjects(workspace)
    const project = projects.find((candidate) => candidate.key === key)
    if (!project) return null
    const role = user.workspaces.find((membership) => membership.slug === workspace)?.role ?? ""
    return (
        <SettingsDialog title="Secrets" crumb={project.name}>
            {MANAGER_ROLES.includes(role) ? (
                <ProjectSecrets
                    key={project.project_id}
                    workspace={workspace}
                    project_id={project.project_id}
                    adding={add}
                    onClose={() => void navigate({ search: {}, replace: true })}
                    addLink={<Link replace to={Route.to} params={{ workspace, key }} search={{ add: true }} />}
                />
            ) : (
                <p>Only workspace owners and admins can manage secrets.</p>
            )}
        </SettingsDialog>
    )
}

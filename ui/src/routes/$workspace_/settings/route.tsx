import { createFileRoute, Outlet } from "@tanstack/react-router"
import { homeRedirect, requireUser } from "@/auth/guards"
import { ProjectNavLink, useWorkspaceProjects } from "@/features/projects"
import { SettingsLayout } from "@/layouts/SettingsLayout"

export const Route = createFileRoute("/$workspace_/settings")({
    beforeLoad: async ({ context, params, location }) => {
        const user = await requireUser(context, location.href)
        if (!user.workspaces.some((member) => member.slug === params.workspace)) throw homeRedirect(user)
        return { user }
    },
    component: SettingsRoute,
})

function SettingsRoute() {
    const { workspace } = Route.useParams()
    const { projects } = useWorkspaceProjects(workspace)
    return (
        <SettingsLayout
            workspace={workspace}
            projectLinks={(query) =>
                projects
                    .filter((project) => project.name.toLowerCase().includes(query))
                    .map((project) => (
                        <ProjectNavLink key={project.project_id} workspace={workspace} project={project} />
                    ))
            }
        >
            <Outlet />
        </SettingsLayout>
    )
}

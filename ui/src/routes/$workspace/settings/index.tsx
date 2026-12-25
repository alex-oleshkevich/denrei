import { MOBILE_QUERY } from "@denrei/kit/hooks/use-is-mobile"
import { createFileRoute, redirect } from "@tanstack/react-router"
import { useWorkspaceProjects } from "@/features/projects"
import { SettingsMenu } from "@/layouts/SettingsLayout"

export const Route = createFileRoute("/$workspace/settings/")({
    staticData: { title: "Settings" },
    beforeLoad: ({ params }) => {
        if (!matchMedia(MOBILE_QUERY).matches) throw redirect({ to: "/$workspace/settings/profile", params })
    },
    component: SettingsIndex,
})

function SettingsIndex() {
    const { workspace } = Route.useParams()
    const { projects } = useWorkspaceProjects(workspace)

    return <SettingsMenu workspace={workspace} projects={projects} />
}

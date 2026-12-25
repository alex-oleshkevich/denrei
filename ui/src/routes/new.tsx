import { createFileRoute, Link, useRouter } from "@tanstack/react-router"
import { requireUser } from "@/auth/guards"
import { useCreateWorkspace } from "@/auth/mutations"
import { LINK_CLASS, WorkspaceNameScreen } from "@/features/auth"

export const Route = createFileRoute("/new")({
    staticData: { title: "New workspace" },
    beforeLoad: async ({ context, location }) => ({ user: await requireUser(context, location.href) }),
    component: NewWorkspaceRoute,
})

function NewWorkspaceRoute() {
    const { user } = Route.useRouteContext()
    const router = useRouter()
    const createWorkspace = useCreateWorkspace()

    return (
        <WorkspaceNameScreen
            footer={
                user.workspaces.length > 0 ? (
                    <Link to="/" className={LINK_CLASS}>
                        Cancel
                    </Link>
                ) : undefined
            }
            defaultName={`${user.name.split(" ")[0]}'s workspace`}
            onSubmit={async (values) => {
                const workspace = await createWorkspace.mutateAsync(values)
                await router.navigate({ to: "/$workspace/", params: { workspace: workspace.slug } })
            }}
        />
    )
}

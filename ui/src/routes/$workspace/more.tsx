import { MOBILE_QUERY } from "@denrei/kit/hooks/use-is-mobile"
import { createFileRoute, Link, redirect } from "@tanstack/react-router"
import { PageIcon, useFavoritePages } from "@/features/pages"
import { projectSections, useWorkspaceProjects } from "@/features/projects"
import { MorePage } from "@/layouts/MorePage"
import { pageLink } from "@/lib/page-path"

export const Route = createFileRoute("/$workspace/more")({
    staticData: { title: "More", scrollsInside: true },
    beforeLoad: ({ params }) => {
        if (!matchMedia(MOBILE_QUERY).matches) throw redirect({ to: "/$workspace/", params })
    },
    component: MoreRoute,
})

function MoreRoute() {
    const { config, user, workspace } = Route.useRouteContext()
    const { projects } = useWorkspaceProjects(workspace.slug)
    const favoritePages = useFavoritePages(workspace.slug)

    return (
        <MorePage
            workspace={workspace}
            workspaces={user.workspaces}
            user={user}
            projects={projects}
            projectSections={projectSections}
            favorites={favoritePages.map((page) => ({
                id: page.page_id,
                label: page.title || "Untitled",
                icon: <PageIcon icon={page.icon} />,
                render: <Link {...pageLink(workspace.slug, page)} />,
            }))}
            canSignOut={config.auth_mode !== "none"}
        />
    )
}

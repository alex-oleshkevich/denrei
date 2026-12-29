import { createFileRoute, Link, Outlet, useMatches, useParams } from "@tanstack/react-router"
import { useWorkspaceProjects } from "@/features/projects"
import { SettingsHeader } from "@/layouts/SettingsLayout"
import { SidebarToggle } from "@/layouts/shell-drawer"

export const Route = createFileRoute("/$workspace/settings")({
    staticData: { scrollsInside: true },
    component: SettingsLayout,
})

function SettingsLayout() {
    const { workspace } = Route.useParams()
    const { key } = useParams({ strict: false })
    // The page under this layout; a dialog route nested in it keeps the page's header.
    const page = useMatches({
        select: (matches) => matches[matches.findIndex((match) => match.routeId === Route.id) + 1],
    })
    const isList = page?.routeId === "/$workspace/settings/"
    const project = useWorkspaceProjects(workspace).projects.find((candidate) => candidate.key === key)
    const title = page?.staticData.title?.replace(" · Settings", "") ?? ""
    // A subpage outside its parent's layout, such as webhooks_/new, goes back to that parent.
    const parent = page?.routeId.includes("_/") ? page.pathname.replace(/\/[^/]+$/, "") : undefined
    const back = isList ? (
        <Link to="/$workspace/more" params={{ workspace }} />
    ) : parent ? (
        <Link to={parent} />
    ) : (
        <Link to="/$workspace/settings" params={{ workspace }} />
    )

    return (
        <>
            <SidebarToggle className="absolute top-2.5 right-3 z-10" />
            <SettingsHeader
                title={project ? title.replace("Project", project.name) : title}
                back={back}
                isPageHeading={isList}
            />
            <Outlet />
        </>
    )
}

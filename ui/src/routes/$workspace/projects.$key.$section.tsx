import { createFileRoute, Link } from "@tanstack/react-router"
import { EmptyState, ViewHeader } from "@/components/app/chrome"
import { NotFoundState } from "@/components/app/route-states"
import { projectSections, useWorkspaceProjects } from "@/features/projects"
import { PanelLayout } from "@/layouts/PanelLayout"

export const Route = createFileRoute("/$workspace/projects/$key/$section")({
    component: ProjectSectionRoute,
})

function ProjectSectionRoute() {
    const { workspace, key, section: sectionId } = Route.useParams()
    const { projects, isLoading } = useWorkspaceProjects(workspace)
    const project = projects.find((candidate) => candidate.key === key)
    const section = projectSections.find((candidate) => candidate.id === sectionId)

    if (!section || (!isLoading && !project)) return <NotFoundState home={<Link to="/" />} />

    return (
        <PanelLayout header={<ViewHeader title={project ? `${project.name} / ${section.label}` : section.label} />}>
            <EmptyState
                icon={<section.icon />}
                title="Nothing here yet"
                description={`${section.label} for this project will show up here.`}
            />
        </PanelLayout>
    )
}

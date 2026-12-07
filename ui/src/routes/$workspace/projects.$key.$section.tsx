import { EmptyState, ViewHeader } from "@denrei/kit/components/app/chrome"
import { NotFoundState } from "@denrei/kit/components/app/route-states"
import { Button } from "@denrei/kit/components/ui/button"
import { createFileRoute, Link } from "@tanstack/react-router"
import { Plus } from "lucide-react"
import { openOverlay } from "@/commands"
import { DisplayOptions, IssueListLoading, ProjectIssues, parseIssueViewSearch } from "@/features/issues"
import { projectSections, useWorkspaceProjects } from "@/features/projects"
import { PanelLayout } from "@/layouts/PanelLayout"

export const Route = createFileRoute("/$workspace/projects/$key/$section")({
    validateSearch: parseIssueViewSearch,
    component: ProjectSectionRoute,
})

function ProjectSectionRoute() {
    const { workspace, key, section: sectionId } = Route.useParams()
    const search = Route.useSearch()
    const navigate = Route.useNavigate()
    const { projects, isLoading } = useWorkspaceProjects(workspace)
    const project = projects.find((candidate) => candidate.key === key)
    const section = projectSections.find((candidate) => candidate.id === sectionId)

    if (!section || (!isLoading && !project)) return <NotFoundState home={<Link to="/" />} />

    const title = project ? `${project.name} / ${section.label}` : section.label

    if (section.id === "issues" && project) {
        return (
            <PanelLayout
                header={
                    <ViewHeader
                        title={title}
                        actions={
                            <>
                                <DisplayOptions search={search} onChange={(next) => navigate({ search: next })} />
                                <Button onClick={() => openOverlay("createIssue")}>
                                    <Plus /> New issue
                                </Button>
                            </>
                        }
                    />
                }
            >
                <ProjectIssues workspace={workspace} project={project} search={search} />
            </PanelLayout>
        )
    }

    if (section.id === "issues") {
        return (
            <PanelLayout header={<ViewHeader title={title} />}>
                <IssueListLoading />
            </PanelLayout>
        )
    }

    return (
        <PanelLayout header={<ViewHeader title={title} />}>
            <EmptyState
                icon={<section.icon />}
                title="Nothing here yet"
                description={`${section.label} for this project will show up here.`}
            />
        </PanelLayout>
    )
}

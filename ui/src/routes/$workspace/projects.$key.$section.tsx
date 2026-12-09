import { EmptyState } from "@denrei/kit/components/app/chrome"
import { CollapsibleLabel } from "@denrei/kit/components/app/responsive"
import { NotFoundState } from "@denrei/kit/components/app/route-states"
import { Button } from "@denrei/kit/components/ui/button"
import { createFileRoute, Link } from "@tanstack/react-router"
import { ListFilter, Plus } from "lucide-react"
import { openOverlay } from "@/commands"
import {
    clearIssueFilters,
    hasIssueFilters,
    IssueListLoading,
    IssueToolbar,
    ProjectIssues,
    parseIssueViewSearch,
    useWorkspaceLabels,
    useWorkspacePeople,
} from "@/features/issues"
import { HomeIndex } from "@/features/pages"
import { ProjectHeader, projectSections, useWorkspaceProjects } from "@/features/projects"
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
    const { people } = useWorkspacePeople(workspace)
    const labels = useWorkspaceLabels(workspace)
    const project = projects.find((candidate) => candidate.key === key)
    const section = projectSections.find((candidate) => candidate.id === sectionId)

    if (!section || (!isLoading && !project)) return <NotFoundState home={<Link to="/" />} />

    if (section.id === "issues" && project) {
        const onSearchChange = (next: typeof search) => navigate({ search: next, replace: true })
        return (
            <PanelLayout
                header={
                    <ProjectHeader
                        workspace={workspace}
                        projectKey={key}
                        crumbs={[{ label: section.label }]}
                        actions={
                            <Button variant="ghost" onClick={() => openOverlay("createIssue")}>
                                <Plus />
                                <CollapsibleLabel>New issue</CollapsibleLabel>
                            </Button>
                        }
                    />
                }
                toolbar={
                    <IssueToolbar search={search} onSearchChange={onSearchChange} people={people} labels={labels} />
                }
            >
                <ProjectIssues
                    workspace={workspace}
                    project={project}
                    search={search}
                    empty={
                        hasIssueFilters(search) ? (
                            <EmptyState
                                icon={<ListFilter />}
                                title="No issues match"
                                description="Try a different filter."
                                action={
                                    <Button variant="outline" onClick={() => onSearchChange(clearIssueFilters(search))}>
                                        Clear filters
                                    </Button>
                                }
                            />
                        ) : undefined
                    }
                />
            </PanelLayout>
        )
    }

    if (section.id === "pages") return <HomeIndex workspace={workspace} projectKey={key} />

    return (
        <PanelLayout
            header={<ProjectHeader workspace={workspace} projectKey={key} crumbs={[{ label: section.label }]} />}
        >
            <IssueListLoading />
        </PanelLayout>
    )
}

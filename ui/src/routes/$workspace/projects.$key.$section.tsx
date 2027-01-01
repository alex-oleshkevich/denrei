import { EmptyState } from "@denrei/kit/components/app/chrome"
import { CollapsibleLabel } from "@denrei/kit/components/app/responsive"
import { NotFoundState } from "@denrei/kit/components/app/route-states"
import { Button } from "@denrei/kit/components/ui/button"
import { createFileRoute, Link } from "@tanstack/react-router"
import { ListFilter, Plus } from "lucide-react"
import { type ComponentProps, useMemo } from "react"
import { openOverlay } from "@/commands"
import { useProjectApps } from "@/features/apps"
import {
    clearIssueFilters,
    hasIssueFilters,
    IssueListLoading,
    IssueToolbar,
    ProjectIssues,
    parseIssueViewSearch,
    projectLabels,
    TrashedIssues,
    useWorkspaceLabels,
    useWorkspacePeople,
} from "@/features/issues"
import { ProjectHeader, projectSections, useWorkspaceProjects } from "@/features/projects"
import { useProjectReleases } from "@/features/releases"
import { useDocumentTitle } from "@/lib/document-title"

export const Route = createFileRoute("/$workspace/projects/$key/$section")({
    staticData: { scrollsInside: true, createCommand: "new-issue" },
    validateSearch: parseIssueViewSearch,
    component: ProjectSectionRoute,
})

type ProjectIssueToolbarProps = Omit<ComponentProps<typeof IssueToolbar>, "releases" | "apps"> & {
    workspace: string
    project_id: string
}

function ProjectIssueToolbar({ workspace, project_id, ...props }: ProjectIssueToolbarProps) {
    const { releases } = useProjectReleases(workspace, project_id)
    const { apps } = useProjectApps(workspace, project_id)
    return <IssueToolbar {...props} releases={releases} apps={apps} />
}

function ProjectSectionRoute() {
    const { workspace, key: routeKey, section: sectionId } = Route.useParams()
    const key = routeKey.toUpperCase()
    const search = Route.useSearch()
    const navigate = Route.useNavigate()
    const { projects, isLoading } = useWorkspaceProjects(workspace)
    const { assignable } = useWorkspacePeople(workspace)
    const labels = useWorkspaceLabels(workspace)
    const project = projects.find((candidate) => candidate.key === key)
    const offeredLabels = useMemo(
        () => (project ? projectLabels(labels, project.project_id) : labels),
        [labels, project],
    )
    const section = projectSections.find((candidate) => candidate.id === sectionId)
    useDocumentTitle([section?.label, key])

    if (!section || (!isLoading && !project)) {
        return (
            <>
                <ProjectHeader workspace={workspace} projectKey={key} crumbs={[]} />
                <NotFoundState home={<Link to="/" />} />
            </>
        )
    }

    if (section.id === "issues" && project) {
        const onSearchChange = (next: typeof search) => navigate({ search: next, replace: true })
        const noMatch = hasIssueFilters(search) ? (
            <EmptyState
                icon={<ListFilter />}
                title="No issues match these filters."
                action={
                    <Button variant="outline" onClick={() => onSearchChange(clearIssueFilters(search))}>
                        Clear filters
                    </Button>
                }
            />
        ) : undefined
        return (
            <>
                <ProjectHeader
                    workspace={workspace}
                    projectKey={key}
                    crumbs={[{ label: section.label }]}
                    create={
                        <Button variant="ghost" onClick={() => openOverlay("createIssue")}>
                            <Plus />
                            <CollapsibleLabel>New issue</CollapsibleLabel>
                        </Button>
                    }
                    toolbar={
                        <ProjectIssueToolbar
                            workspace={workspace}
                            project_id={project.project_id}
                            search={search}
                            onSearchChange={onSearchChange}
                            people={assignable}
                            labels={offeredLabels}
                        />
                    }
                />
                {search.tab === "trashed" ? (
                    <TrashedIssues workspace={workspace} project={project} search={search} noMatch={noMatch} />
                ) : (
                    <ProjectIssues
                        key={project.project_id}
                        workspace={workspace}
                        project={project}
                        search={search}
                        empty={noMatch}
                    />
                )}
            </>
        )
    }

    return (
        <>
            <ProjectHeader workspace={workspace} projectKey={key} crumbs={[{ label: section.label }]} />
            <IssueListLoading />
        </>
    )
}

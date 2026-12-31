import { ErrorState } from "@denrei/kit/components/app/route-states"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { createFileRoute, Link } from "@tanstack/react-router"
import { useLabelSettings, useTrashedLabels } from "@/features/issues"
import { type ProjectData, useWorkspaceProjects } from "@/features/projects"
import { LabelsSettings, parseLabelsSearch } from "@/features/settings"
import { SettingsDialog } from "@/layouts/SettingsLayout"

export const Route = createFileRoute("/$workspace/settings/projects/$key/labels")({
    staticData: { title: "Project labels · Settings" },
    validateSearch: parseLabelsSearch,
    component: ProjectLabelsRoute,
})

function ProjectLabelsRoute() {
    const { workspace, key } = Route.useParams()
    const { projects } = useWorkspaceProjects(workspace)
    const project = projects.find((candidate) => candidate.key === key)
    if (!project) return null

    return (
        <SettingsDialog title="Labels" crumb={project.name} description={`Labels only ${project.name} issues can use.`}>
            <ProjectLabels workspace={workspace} project={project} />
        </SettingsDialog>
    )
}

type ProjectLabelsProps = { workspace: string; project: ProjectData }

function ProjectLabels({ workspace, project }: ProjectLabelsProps) {
    const search = Route.useSearch()
    const navigate = Route.useNavigate()
    const trash = useTrashedLabels(workspace, project.project_id, search.trashed === true)
    const {
        labels,
        groups,
        mergeTargets,
        isLoading,
        error,
        createLabel,
        updateLabel,
        mergeLabel,
        deleteLabel,
        restoreLabel,
    } = useLabelSettings(workspace, project.project_id)

    if (error)
        return <ErrorState line="Could not load labels." onReload={() => location.reload()} home={<Link to="/" />} />

    if (isLoading) return <Skeleton className="h-48 w-full" />

    return (
        <LabelsSettings
            labels={labels}
            groups={groups}
            mergeTargets={mergeTargets}
            onCreate={createLabel}
            onUpdate={updateLabel}
            onMerge={mergeLabel}
            onDelete={deleteLabel}
            onRestore={restoreLabel}
            search={search}
            onSearchChange={(next) => navigate({ search: next, replace: true })}
            trash={{
                labels: trash.labels,
                isLoading: trash.isLoading,
                error: trash.error?.message,
                onRetry: trash.retry,
            }}
        />
    )
}

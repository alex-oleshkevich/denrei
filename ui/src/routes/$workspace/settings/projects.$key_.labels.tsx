import { ErrorState, NotFoundState } from "@denrei/kit/components/app/route-states"
import { SettingsTitle } from "@denrei/kit/components/app/settings/layout"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { createFileRoute, Link } from "@tanstack/react-router"
import { useLabelSettings } from "@/features/issues"
import { type ProjectData, useWorkspaceProjects } from "@/features/projects"
import { LabelsSettings } from "@/features/settings"
import { SettingsPage } from "@/layouts/SettingsLayout"
import { useWorkspaceAccess } from "@/layouts/use-live-sync"

export const Route = createFileRoute("/$workspace/settings/projects/$key_/labels")({
    staticData: { title: "Project labels · Settings" },
    component: ProjectLabelsRoute,
})

function ProjectLabelsRoute() {
    const { workspace, key } = Route.useParams()
    const hasAccess = useWorkspaceAccess(workspace)
    const { projects, isLoading, error } = useWorkspaceProjects(workspace)
    const project = projects.find((candidate) => candidate.key === key)
    const home = <Link to="/" />

    if (!hasAccess) {
        return (
            <ErrorState
                line="You no longer have access to this workspace."
                onReload={() => location.reload()}
                home={home}
            />
        )
    }
    if (error) return <ErrorState line="Could not load projects." onReload={() => location.reload()} home={home} />
    if (isLoading)
        return (
            <SettingsPage>
                <Skeleton className="h-6 w-48" />
                <Skeleton className="mt-6 h-48 w-full" />
            </SettingsPage>
        )
    if (!project) return <NotFoundState home={home} />

    return <ProjectLabels workspace={workspace} project={project} />
}

type ProjectLabelsProps = { workspace: string; project: ProjectData }

function ProjectLabels({ workspace, project }: ProjectLabelsProps) {
    const { labels, groups, mergeTargets, isLoading, error, createLabel, updateLabel, mergeLabel } = useLabelSettings(
        workspace,
        project.project_id,
    )

    if (error)
        return <ErrorState line="Could not load labels." onReload={() => location.reload()} home={<Link to="/" />} />

    return (
        <SettingsPage>
            <SettingsTitle title="Labels" description={`Labels only ${project.name} issues can use.`} />
            {isLoading ? (
                <Skeleton className="h-48 w-full" />
            ) : (
                <LabelsSettings
                    labels={labels}
                    groups={groups}
                    mergeTargets={mergeTargets}
                    onCreate={createLabel}
                    onUpdate={updateLabel}
                    onMerge={mergeLabel}
                />
            )}
        </SettingsPage>
    )
}

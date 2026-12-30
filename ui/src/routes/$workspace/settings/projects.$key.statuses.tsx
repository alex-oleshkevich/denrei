import { ErrorState } from "@denrei/kit/components/app/route-states"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { createFileRoute, Link } from "@tanstack/react-router"
import { useDropOverlayRequest } from "@/commands"
import { type ProjectData, useWorkspaceProjects } from "@/features/projects"
import { useReleaseStatuses } from "@/features/releases"
import { ReleaseStatusesSettings } from "@/features/settings"
import { SettingsDialog } from "@/layouts/SettingsLayout"

export const Route = createFileRoute("/$workspace/settings/projects/$key/statuses")({
    staticData: { title: "Statuses · Settings" },
    component: ProjectStatusesRoute,
})

function ProjectStatusesRoute() {
    const { workspace, key } = Route.useParams()
    const { projects } = useWorkspaceProjects(workspace)
    const project = projects.find((candidate) => candidate.key === key)
    if (!project) return null

    return (
        <SettingsDialog
            title="Statuses"
            crumb={project.name}
            description={`The steps that releases of ${project.name} go through.`}
        >
            <ProjectStatuses workspace={workspace} project={project} />
        </SettingsDialog>
    )
}

type ProjectStatusesProps = { workspace: string; project: ProjectData }

function ProjectStatuses({ workspace, project }: ProjectStatusesProps) {
    const { statuses, isLoading, error, retry, createStatus, renameStatus, moveStatus, deleteStatus } =
        useReleaseStatuses(workspace, project.project_id)
    useDropOverlayRequest("createPlanningStatus", Boolean(error))
    useDropOverlayRequest("createStabilizingStatus", Boolean(error))

    if (error) return <ErrorState line="Could not load statuses." onReload={retry} home={<Link to="/" />} />

    if (isLoading) return <Skeleton className="h-48 w-full" />

    return (
        <ReleaseStatusesSettings
            statuses={statuses}
            onCreate={createStatus}
            onRename={renameStatus}
            onMove={moveStatus}
            onDelete={deleteStatus}
        />
    )
}

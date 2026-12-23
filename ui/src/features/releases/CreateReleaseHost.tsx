import { toast } from "@denrei/kit/components/ui/toast"
import { useMutation } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { useEffect, useState } from "react"
import { closeOverlay, useOverlayRequest } from "@/commands"
import { useProjectApps } from "@/features/apps"
import type { ProjectData } from "@/features/projects"
import { NewReleaseDialog } from "./NewReleaseDialog"
import { releaseLabel } from "./release-parts"
import { type ReleaseInput, useProjectReleases, useVersionSuggestion, type VersionBump } from "./releases-data"

export type CreateReleaseHostProps = {
    workspace: string
    projects: readonly ProjectData[]
    routeProjectKey?: string
}

export function CreateReleaseHost({ workspace, projects, routeProjectKey }: CreateReleaseHostProps) {
    const { name, seq } = useOverlayRequest()
    useEffect(() => closeOverlay, [])
    const defaultProject = projects.find((project) => project.key === routeProjectKey) ?? projects[0]
    if (name !== "createRelease" || !defaultProject) return null

    return (
        <CreateReleaseSession
            key={seq}
            workspace={workspace}
            projects={projects}
            defaultProjectId={defaultProject.project_id}
        />
    )
}

type CreateReleaseSessionProps = {
    workspace: string
    projects: readonly ProjectData[]
    defaultProjectId: string
}

function CreateReleaseSession({ workspace, projects, defaultProjectId }: CreateReleaseSessionProps) {
    const [projectId, setProjectId] = useState(defaultProjectId)
    const [bump, setBump] = useState<VersionBump>()
    const [targetDate, setTargetDate] = useState<string>()
    const navigate = useNavigate()
    const { createRelease } = useProjectReleases(workspace, projectId)
    const { apps } = useProjectApps(workspace, projectId)
    const project = projects.find((candidate) => candidate.project_id === projectId)
    const hasScheme = project !== undefined && project.version_scheme !== "none"
    const suggestion = useVersionSuggestion(workspace, projectId, { bump, target_date: targetDate }, hasScheme)

    const create = useMutation({
        mutationFn: (input: ReleaseInput) => createRelease(input),
        onSuccess: ({ release, version_hint }) => {
            toast.add({
                title: `Created release ${releaseLabel(release)}`,
                description: version_hint ?? undefined,
                type: "success",
                actionProps: {
                    children: "Open",
                    onClick: () =>
                        navigate({
                            to: "/$workspace/projects/$key/releases/$release_id",
                            params: { workspace, key: project?.key ?? "", release_id: release.release_id },
                        }),
                },
            })
            closeOverlay()
        },
    })

    return (
        <NewReleaseDialog
            projects={projects}
            projectId={projectId}
            onProjectChange={(picked) => {
                if (create.isPending) return
                create.reset()
                setProjectId(picked)
            }}
            apps={apps}
            suggestion={hasScheme ? suggestion.data : undefined}
            isSuggesting={hasScheme && suggestion.isFetching}
            bump={bump}
            onBumpChange={setBump}
            targetDate={targetDate}
            onTargetDateChange={setTargetDate}
            isPending={create.isPending}
            error={create.error}
            onSubmit={(input) => create.mutate(input)}
            onClose={closeOverlay}
        />
    )
}

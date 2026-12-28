import { InitialMark } from "@denrei/kit/components/app/initial-mark"
import { Chip } from "@denrei/kit/components/app/pills"
import { toast } from "@denrei/kit/components/ui/toast"
import { useNavigate } from "@tanstack/react-router"
import { useEffect, useRef, useState } from "react"
import { closeOverlay, useOverlayRequest } from "@/commands"
import { type ProjectData, ProjectPicker } from "@/features/projects"
import { EnvironmentFormDialog } from "./EnvironmentFormDialog"
import { type EnvironmentInput, useProjectEnvironments } from "./environments-data"

export type CreateEnvironmentHostProps = {
    workspace: string
    projects: readonly ProjectData[]
    routeProjectKey?: string
}

export function CreateEnvironmentHost({ workspace, projects, routeProjectKey }: CreateEnvironmentHostProps) {
    const { name, seq } = useOverlayRequest()
    useEffect(() => closeOverlay, [])
    const defaultProject = projects.find((project) => project.key === routeProjectKey) ?? projects[0]
    if (name !== "createEnvironment" || !defaultProject) return null

    return (
        <CreateEnvironmentSession
            key={seq}
            workspace={workspace}
            projects={projects}
            defaultProjectId={defaultProject.project_id}
        />
    )
}

type CreateEnvironmentSessionProps = {
    workspace: string
    projects: readonly ProjectData[]
    defaultProjectId: string
}

function CreateEnvironmentSession({ workspace, projects, defaultProjectId }: CreateEnvironmentSessionProps) {
    const [projectId, setProjectId] = useState(defaultProjectId)
    const project = projects.find((candidate) => candidate.project_id === projectId)
    const { save } = useProjectEnvironments(workspace, projectId)
    const navigate = useNavigate()
    const isSubmittingRef = useRef(false)

    const create = (input: EnvironmentInput) => {
        // A double click submits again before the button is disabled.
        if (isSubmittingRef.current) return
        isSubmittingRef.current = true
        save.mutate(
            { input },
            {
                onSuccess: ({ environment_id }) => {
                    toast.add({
                        title: "Created environment",
                        description: input.name,
                        type: "success",
                        actionProps: {
                            children: "Open",
                            onClick: () =>
                                navigate({
                                    to: "/$workspace/projects/$key/environments",
                                    params: { workspace, key: project?.key ?? "" },
                                    search: { environment: environment_id },
                                }),
                        },
                    })
                    closeOverlay()
                },
                onSettled: () => {
                    isSubmittingRef.current = false
                },
            },
        )
    }

    return (
        <EnvironmentFormDialog
            crumb={project?.name}
            isPending={save.isPending}
            error={save.error}
            onSubmit={create}
            onClose={closeOverlay}
        >
            <ProjectPicker
                projects={projects}
                value={projectId}
                onChange={(picked) => {
                    if (save.isPending) return
                    save.reset()
                    setProjectId(picked)
                }}
            >
                <Chip
                    className="self-start"
                    icon={project && <InitialMark name={project.name} hue={project.hue} />}
                    label={project?.name ?? "Project"}
                />
            </ProjectPicker>
        </EnvironmentFormDialog>
    )
}

import { InitialMark } from "@denrei/kit/components/app/initial-mark"
import { Chip } from "@denrei/kit/components/app/pills"
import { toast } from "@denrei/kit/components/ui/toast"
import { useMutation } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { useEffect, useState } from "react"
import { closeOverlay, useOverlayRequest } from "@/commands"
import { type ProjectData, ProjectPicker } from "@/features/projects"
import { AppDialog } from "./app-dialogs"
import { useProjectApps } from "./apps-data"
import { type DeliveryPreset, DeliveryPresetField } from "./DeliveryPresetField"

export type CreateAppHostProps = {
    workspace: string
    projects: readonly ProjectData[]
    routeProjectKey?: string
}

export function CreateAppHost({ workspace, projects, routeProjectKey }: CreateAppHostProps) {
    const { name, seq } = useOverlayRequest()
    useEffect(() => closeOverlay, [])
    const defaultProject = projects.find((project) => project.key === routeProjectKey) ?? projects[0]
    if (name !== "createApp" || !defaultProject) return null

    return (
        <CreateAppSession
            key={seq}
            workspace={workspace}
            projects={projects}
            defaultProjectId={defaultProject.project_id}
        />
    )
}

type CreateAppSessionProps = {
    workspace: string
    projects: readonly ProjectData[]
    defaultProjectId: string
}

function CreateAppSession({ workspace, projects, defaultProjectId }: CreateAppSessionProps) {
    const [projectId, setProjectId] = useState(defaultProjectId)
    const [preset, setPreset] = useState<DeliveryPreset>("web")
    const project = projects.find((candidate) => candidate.project_id === projectId)
    const { createApp } = useProjectApps(workspace, projectId)
    const navigate = useNavigate()
    const create = useMutation({
        mutationFn: (name: string) => createApp(name, preset),
        onSuccess: (app) => {
            toast.add({
                title: "Created app",
                description: app.name,
                type: "success",
                actionProps: {
                    children: "Open",
                    onClick: () =>
                        navigate({
                            to: "/$workspace/settings/projects/$key/apps",
                            params: { workspace, key: project?.key ?? "" },
                            search: { app: app.app_id },
                            // Inside the Apps dialog, moving to an app adds no history entry.
                            replace: location.pathname === `/${workspace}/settings/projects/${project?.key}/apps`,
                        }),
                },
            })
            closeOverlay()
        },
    })

    return (
        <AppDialog
            crumb={project?.name}
            isPending={create.isPending}
            error={create.error}
            onSubmit={create.mutate}
            onClose={closeOverlay}
        >
            <DeliveryPresetField value={preset} onChange={setPreset} />
            <ProjectPicker
                projects={projects}
                value={projectId}
                onChange={(picked) => {
                    if (create.isPending) return
                    create.reset()
                    setProjectId(picked)
                }}
            >
                <Chip
                    className="self-start"
                    icon={project && <InitialMark name={project.name} hue={project.hue} />}
                    label={project?.name ?? "Project"}
                />
            </ProjectPicker>
        </AppDialog>
    )
}

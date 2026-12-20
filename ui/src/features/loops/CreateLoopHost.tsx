import { defaultRecurrence, todayIn, toRRule } from "@denrei/kit/lib/recurrence"
import { useNavigate } from "@tanstack/react-router"
import { useCallback, useEffect, useMemo } from "react"
import { closeOverlay, useOverlayRequest } from "@/commands"
import { useWorkspacePeople } from "@/features/issues"
import { useWorkspaceProjects } from "@/features/projects"
import { useAgentChoices } from "@/features/sessions"
import { useWorkspaceSettings } from "@/features/settings"
import { CreateLoopDialog, type LoopDraft } from "./CreateLoopDialog"
import { useLoopActions, useRecurrencePreview } from "./loops-data"

export type CreateLoopHostProps = { workspace: string; viewerId: string; canManage: boolean }

export function CreateLoopHost({ workspace, viewerId, canManage }: CreateLoopHostProps) {
    const { name, seq, defaults } = useOverlayRequest()
    useEffect(() => closeOverlay, [])
    if (name !== "createLoop") return null

    return (
        <CreateLoopSession
            key={seq}
            workspace={workspace}
            viewerId={viewerId}
            canManage={canManage}
            projectId={defaults?.projectId ?? ""}
        />
    )
}

type CreateLoopSessionProps = CreateLoopHostProps & { projectId: string }

function CreateLoopSession({ workspace, viewerId, canManage, projectId }: CreateLoopSessionProps) {
    const navigate = useNavigate()
    const { create } = useLoopActions(workspace)
    const { timezone } = useWorkspaceSettings(workspace)
    const { agents, agentsState, retry } = useAgentChoices(workspace)
    const { projects } = useWorkspaceProjects(workspace)
    const { assignable } = useWorkspacePeople(workspace)
    const { upcomingRuns, previewError, preview } = useRecurrencePreview(workspace, timezone)
    const firstOnlineAgentId = agents.find((agent) => agent.runner?.is_online)?.user_id ?? ""

    const defaults = useMemo<LoopDraft>(
        () => ({
            title: "",
            description: "",
            instructions: "",
            agent_id: firstOnlineAgentId,
            project_id: projectId,
            owner_id: viewerId,
            recurrence: toRRule(defaultRecurrence),
            starts_on: todayIn(timezone),
        }),
        [firstOnlineAgentId, projectId, viewerId, timezone],
    )
    const openLoop = useCallback(
        (loop_id: string) => navigate({ to: "/$workspace/loops/$loop_id", params: { workspace, loop_id } }),
        [navigate, workspace],
    )
    const changeOpen = useCallback((open: boolean) => !open && closeOverlay(), [])

    return (
        <CreateLoopDialog
            workspace={workspace}
            timeZone={timezone}
            defaults={defaults}
            agents={agents}
            agentsState={agentsState}
            onRetryAgents={retry}
            projects={projects}
            people={assignable}
            canChangeOwner={canManage}
            upcomingRuns={upcomingRuns}
            previewError={previewError}
            onPreview={preview}
            onCreate={create}
            onOpenLoop={openLoop}
            onOpenChange={changeOpen}
        />
    )
}

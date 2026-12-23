import { localToday } from "@denrei/kit/lib/dates"
import { defaultRecurrence, todayIn, toRRule } from "@denrei/kit/lib/recurrence"
import { useEffect, useMemo } from "react"
import { closeOverlay, useOverlayRequest } from "@/commands"
import { useWorkspacePeople } from "@/features/issues"
import { useWorkspaceProjects } from "@/features/projects"
import { useAgentChoices } from "@/features/sessions"
import { useWorkspaceSettings } from "@/features/settings"
import { CreateLoopDialog, type LoopDraft } from "./CreateLoopDialog"
import { useLoopCommands } from "./use-loop-commands"

export type CreateLoopHostProps = { workspace: string; viewerId: string; canManage: boolean }

export function CreateLoopHost({ workspace, viewerId, canManage }: CreateLoopHostProps) {
    const { name, seq } = useOverlayRequest()
    useEffect(() => closeOverlay, [])
    if (name !== "createLoop") return null

    return <CreateLoopSession key={seq} workspace={workspace} viewerId={viewerId} canManage={canManage} />
}

function CreateLoopSession({ workspace, viewerId, canManage }: CreateLoopHostProps) {
    const { openLoop, actions } = useLoopCommands(workspace)
    const { timezone } = useWorkspaceSettings(workspace)
    const { agents, agentsState, retry } = useAgentChoices(workspace)
    const { projects } = useWorkspaceProjects(workspace)
    const { assignable } = useWorkspacePeople(workspace)
    const firstOnlineAgentId = agents.find((agent) => agent.runner?.is_online)?.user_id ?? ""

    const defaults = useMemo<LoopDraft>(
        () => ({
            title: "",
            description: "",
            instructions: "",
            agent_id: firstOnlineAgentId,
            project_id: "",
            owner_id: viewerId,
            recurrence: toRRule(defaultRecurrence),
            starts_on: timezone ? todayIn(timezone) : localToday(),
        }),
        [firstOnlineAgentId, viewerId, timezone],
    )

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
            onCreate={actions.create}
            onOpenLoop={openLoop}
            onOpenChange={(open) => !open && closeOverlay()}
        />
    )
}

import { Composer } from "@denrei/kit/components/app/composer"
import { toast } from "@denrei/kit/components/ui/toast"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { type ReactNode, useState } from "react"
import { apiErrorMessage } from "@/lib/api"
import { type AgentsState, agentSetupHint } from "./agent-setup-hint"
import { PromptAttachments } from "./PromptAttachments"
import { AgentChip, ChoiceChip } from "./SessionChips"
import type { AgentChoice, NewSessionInput } from "./sessions-data"
import { ATTACHMENT_ACCEPT, useAttachments } from "./use-attachments"

export type NewSessionComposerProps = {
    workspace: string
    agents: readonly AgentChoice[]
    agentsState?: AgentsState
    onRetryAgents?: () => void
    projectId?: string
    autoFocus?: boolean
    onStart: (input: NewSessionInput) => Promise<void>
    projectChip?: ReactNode
}

export function NewSessionComposer({
    workspace,
    agents,
    agentsState = "ready",
    onRetryAgents,
    projectId,
    autoFocus,
    onStart,
    projectChip,
}: NewSessionComposerProps) {
    const [agentId, setAgentId] = useState<string | null>(null)
    const [selectedModel, setModel] = useState<string | null>(null)
    const [selectedEffort, setEffort] = useState<string | null>(null)
    const files = useAttachments(workspace)
    const isMobile = useIsMobile()

    const agent =
        agents.find((candidate) => candidate.user_id === agentId) ??
        agents.find((candidate) => candidate.runner !== null) ??
        agents[0]
    const runner = agent?.runner ?? undefined
    const isOffline = runner !== undefined && !runner.is_online
    const model = runner?.models.some(({ id }) => id === selectedModel) ? selectedModel : null
    const effort = runner?.efforts.some(({ id }) => id === selectedEffort) ? selectedEffort : null
    const offlineReason = isOffline ? `${runner.name} is offline.` : undefined

    const pickAgent = (next: string) => {
        setAgentId(next)
        setModel(null)
        setEffort(null)
    }

    const start = async (text: string) => {
        if (!agent || !runner) return
        try {
            await onStart({
                text,
                file_ids: files.fileIds,
                project_id: projectId,
                agent_id: agent.user_id,
                model,
                effort,
            })
        } catch (error) {
            toast.add({ title: apiErrorMessage(error, "text"), type: "error" })
            throw error
        }
        files.clear()
    }

    return (
        <Composer
            aria-label="Describe a task"
            placeholder={isMobile ? "Describe a task…" : `Describe a task for ${agent?.name ?? "an agent"}…`}
            disabled={!agent}
            canSubmit={runner !== undefined && !files.isUploading && !files.hasProblem}
            onSubmit={start}
            attachments={
                files.attachments.length > 0 && (
                    <PromptAttachments attachments={files.attachments} onRemove={files.remove} />
                )
            }
            onAddFiles={files.add}
            accept={ATTACHMENT_ACCEPT}
            hint={agentSetupHint(agentsState, onRetryAgents, agent)}
            autoFocus={autoFocus}
            chips={
                agent && (
                    <>
                        <AgentChip agents={agents} value={agent.user_id} onChange={pickAgent} />
                        {projectChip}
                        <ChoiceChip
                            title="Model"
                            defaultLabel="Default model"
                            choices={runner?.models ?? []}
                            value={model}
                            disabled={isOffline || !runner}
                            disabledReason={offlineReason}
                            onChange={setModel}
                        />
                        <ChoiceChip
                            title="Effort"
                            defaultLabel="Default effort"
                            choices={runner?.efforts ?? []}
                            value={effort}
                            disabled={isOffline || !runner}
                            disabledReason={offlineReason}
                            onChange={setEffort}
                        />
                    </>
                )
            }
        />
    )
}

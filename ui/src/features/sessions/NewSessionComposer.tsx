import { Composer } from "@denrei/kit/components/app/composer"
import { toast } from "@denrei/kit/components/ui/toast"
import { useState } from "react"
import { apiErrorMessage } from "@/lib/api"
import { PromptAttachments } from "./PromptAttachments"
import { AgentChip, ChoiceChip } from "./SessionChips"
import type { AgentChoice, NewSessionInput, RunnerChoice } from "./sessions-data"
import { ATTACHMENT_ACCEPT, useAttachments } from "./use-attachments"

export type NewSessionComposerProps = {
    workspace: string
    agents: readonly AgentChoice[]
    agentsState?: "loading" | "error" | "ready"
    onRetryAgents?: () => void
    projectId?: string
    autoFocus?: boolean
    onStart: (input: NewSessionInput) => Promise<void>
}

function hintFor(
    agentsState: "loading" | "error" | "ready",
    onRetryAgents: (() => void) | undefined,
    agent: AgentChoice | undefined,
    runner: RunnerChoice | undefined,
) {
    if (agentsState === "loading") return "Loading agents…"
    if (agentsState === "error")
        return (
            <>
                Could not load agents.{" "}
                <button type="button" className="underline" onClick={onRetryAgents}>
                    Try again
                </button>
            </>
        )
    if (!agent) return "No agents yet. Add one in Settings → Agents."
    if (!runner) return `${agent.name} has no runner. Start one with denrei-runner run.`
    return undefined
}

export function NewSessionComposer({
    workspace,
    agents,
    agentsState = "ready",
    onRetryAgents,
    projectId,
    autoFocus,
    onStart,
}: NewSessionComposerProps) {
    const [agentId, setAgentId] = useState<string | null>(null)
    const [selectedModel, setModel] = useState<string | null>(null)
    const [selectedEffort, setEffort] = useState<string | null>(null)
    const files = useAttachments(workspace)

    const agent =
        agents.find((candidate) => candidate.user_id === agentId) ??
        agents.find((candidate) => candidate.runner !== null) ??
        agents[0]
    const runner = agent?.runner ?? undefined
    const isOffline = runner !== undefined && !runner.is_online
    const model = runner?.is_online && runner.models.some(({ id }) => id === selectedModel) ? selectedModel : null
    const effort = runner?.is_online && runner.efforts.some(({ id }) => id === selectedEffort) ? selectedEffort : null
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
            placeholder={`Describe a task for ${agent?.name ?? "an agent"}…`}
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
            hint={hintFor(agentsState, onRetryAgents, agent, runner)}
            autoFocus={autoFocus}
            chips={
                agent && (
                    <>
                        <AgentChip agents={agents} value={agent.user_id} onChange={pickAgent} />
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

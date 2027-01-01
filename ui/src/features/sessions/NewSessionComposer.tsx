import { Composer, type ComposerDraft, type ComposerHandle } from "@denrei/kit/components/app/composer"
import { OptionSelect } from "@denrei/kit/components/app/settings/select"
import { toast } from "@denrei/kit/components/ui/toast"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { useQueryClient } from "@tanstack/react-query"
import { type ReactNode, type Ref, useRef, useState } from "react"
import { apiErrorMessage } from "@/lib/api"
import { type CarryTo, carryText, unsent } from "@/lib/carried-text"
import { type AgentsState, agentSetupHint } from "./agent-setup-hint"
import { PromptAttachments } from "./PromptAttachments"
import { AgentChip, ChoiceChip } from "./SessionChips"
import { type AgentChoice, ASSISTANT_EFFORTS, type NewSessionInput, useProviderModels } from "./sessions-data"
import { ATTACHMENT_ACCEPT, useAttachments } from "./use-attachments"

export type NewSessionComposerProps = {
    workspace: string
    agents: readonly AgentChoice[]
    agentsState?: AgentsState
    onRetryAgents?: () => void
    projectId?: string
    autoFocus?: boolean
    /** Call `carryTo` before the new chat shows, so that what was typed since Send goes to its message box. */
    onStart: (input: NewSessionInput, carryTo: CarryTo) => Promise<void>
    projectChip?: ReactNode
    /** What the message is about, above the text. */
    context?: ReactNode
    draft?: ComposerDraft
    ref?: Ref<ComposerHandle>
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
    context,
    draft,
    ref,
}: NewSessionComposerProps) {
    const [agentId, setAgentId] = useState<string | null>(null)
    const [model, setModel] = useState<string | null>(null)
    const [effort, setEffort] = useState<string | null>(null)
    const files = useAttachments(workspace)
    const isMobile = useIsMobile()
    const queryClient = useQueryClient()
    const typed = useRef(draft?.text ?? "")

    const agent =
        agents.find((candidate) => candidate.user_id === agentId) ??
        agents.find((candidate) => candidate.is_assistant) ??
        agents.find((candidate) => candidate.runner !== null) ??
        agents[0]
    const providerId = agent?.provider_id
    const providerModels = useProviderModels(workspace, providerId)
    const models = agent?.is_assistant ? (providerModels.data ?? []) : (agent?.runner?.models ?? [])
    const efforts = agent?.is_assistant ? ASSISTANT_EFFORTS : (agent?.runner?.efforts ?? [])
    const hasUnsupportedFiles = agent?.is_assistant && files.attachments.length > 0
    const canStart = Boolean(agent?.is_assistant || agent?.runner) && !hasUnsupportedFiles

    const start = async (text: string) => {
        if (!agent || !canStart) return
        const input = {
            text,
            file_ids: files.fileIds,
            project_id: projectId,
            agent_id: agent.user_id,
            model: model ?? undefined,
            effort: effort ?? undefined,
        }
        try {
            await onStart(input, (sessionId) => carryText(queryClient, sessionId, () => unsent(typed.current, text)))
        } catch (error) {
            toast.add({ title: apiErrorMessage(error, "text"), type: "error" })
            throw error
        }
        files.clear()
    }

    return (
        <Composer
            ref={ref}
            draft={{
                text: draft?.text ?? "",
                onChange: (next) => {
                    typed.current = next
                    draft?.onChange(next)
                },
            }}
            aria-label="Describe a task"
            placeholder={isMobile ? "Describe a task…" : `Describe a task for ${agent?.name ?? "an agent"}…`}
            disabled={!agent}
            canSubmit={canStart && !files.isUploading && !files.hasProblem}
            onSubmit={start}
            attachments={
                (context || files.attachments.length > 0) && (
                    <>
                        {context}
                        {files.attachments.length > 0 && (
                            <PromptAttachments attachments={files.attachments} onRemove={files.remove} />
                        )}
                    </>
                )
            }
            onAddFiles={agent?.is_assistant ? undefined : files.add}
            accept={ATTACHMENT_ACCEPT}
            hint={
                hasUnsupportedFiles
                    ? "Remove attachments to use an Assistant."
                    : agentSetupHint(agentsState, onRetryAgents, agent)
            }
            autoFocus={autoFocus}
            chips={
                agent && (
                    <>
                        <AgentChip
                            agents={agents}
                            value={agent.user_id}
                            onChange={(id) => {
                                setAgentId(id)
                                setModel(null)
                                setEffort(null)
                            }}
                        />
                        <OptionSelect
                            label="Model"
                            allowCustom={agent.is_assistant}
                            value={model ?? ""}
                            options={[
                                { value: "", label: "Default model" },
                                ...models.map((choice) => ({ value: choice.id, label: choice.name })),
                            ]}
                            onChange={(value) => setModel(value || null)}
                        />
                        <ChoiceChip
                            title="Effort"
                            defaultLabel="Default effort"
                            choices={efforts}
                            value={effort}
                            onChange={setEffort}
                        />
                        {projectChip}
                    </>
                )
            }
        />
    )
}

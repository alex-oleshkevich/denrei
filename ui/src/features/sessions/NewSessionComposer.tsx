import { Composer } from "@denrei/kit/components/app/composer"
import { toast } from "@denrei/kit/components/ui/toast"
import { useState } from "react"
import type { ProjectData } from "@/features/projects"
import { PromptAttachments } from "./PromptAttachments"
import { AgentChip, ChoiceChip, ProjectChip, RunnerChip } from "./SessionChips"
import type { AgentChoice, NewSessionInput, RunnerChoice } from "./sessions-data"
import { ATTACHMENT_ACCEPT, useAttachments } from "./use-attachments"

export type NewSessionComposerProps = {
    workspace: string
    agents: readonly AgentChoice[]
    projects: readonly ProjectData[]
    onStart: (input: NewSessionInput) => Promise<void>
}

function hintFor(agent: AgentChoice | undefined, runner: RunnerChoice | undefined, projectId: string | null) {
    if (!agent) return "No agents yet. Add one in Settings → Agents."
    if (!runner) return `${agent.name} has no runner. Start one with denrei-runner run.`
    if (!runner.is_online) return `${runner.name} is offline. Your message waits until it is back.`
    if (projectId === null) return "Runs in a temporary folder that is deleted when the session closes."
    return undefined
}

export function NewSessionComposer({ workspace, agents, projects, onStart }: NewSessionComposerProps) {
    const [projectId, setProjectId] = useState<string | null>(null)
    const [agentId, setAgentId] = useState<string | null>(null)
    const [runnerId, setRunnerId] = useState<string | null>(null)
    const [model, setModel] = useState<string | null>(null)
    const [effort, setEffort] = useState<string | null>(null)
    const files = useAttachments(workspace)

    const agent =
        agents.find((candidate) => candidate.user_id === agentId) ??
        agents.find((candidate) => candidate.runners.length > 0) ??
        agents[0]
    const runner = agent?.runners.find((candidate) => candidate.runner_id === runnerId) ?? agent?.runners[0]
    const isOffline = runner !== undefined && !runner.is_online

    const pickAgent = (next: string) => {
        setAgentId(next)
        setRunnerId(null)
        setModel(null)
        setEffort(null)
    }

    const pickRunner = (next: string) => {
        setRunnerId(next)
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
                runner_id: runner.runner_id,
                model,
                effort,
            })
        } catch (error) {
            toast.add({ title: "Could not start the session. Try again.", type: "error" })
            throw error
        }
        files.clear()
    }

    return (
        <Composer
            aria-label="Describe a task"
            placeholder={`Describe a task for ${agent?.name ?? "an agent"}…`}
            disabled={!agent}
            canSubmit={runner !== undefined && !files.isUploading}
            onSubmit={start}
            attachments={
                files.attachments.length > 0 && (
                    <PromptAttachments attachments={files.attachments} onRemove={files.remove} />
                )
            }
            onAddFiles={files.add}
            accept={ATTACHMENT_ACCEPT}
            hint={hintFor(agent, runner, projectId)}
            chips={
                agent && (
                    <>
                        <ProjectChip projects={projects} value={projectId} onChange={setProjectId} />
                        <AgentChip agents={agents} value={agent.user_id} onChange={pickAgent} />
                        <ChoiceChip
                            title="Model"
                            defaultLabel="Default model"
                            choices={runner?.models ?? []}
                            value={model}
                            disabled={isOffline || !runner}
                            onChange={setModel}
                        />
                        <ChoiceChip
                            title="Effort"
                            defaultLabel="Default effort"
                            choices={runner?.efforts ?? []}
                            value={effort}
                            disabled={isOffline || !runner}
                            onChange={setEffort}
                        />
                        <RunnerChip runners={agent.runners} value={runner?.runner_id ?? null} onChange={pickRunner} />
                    </>
                )
            }
        />
    )
}

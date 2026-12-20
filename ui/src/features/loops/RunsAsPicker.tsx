import { PersonPicker, type PickerBaseProps } from "@denrei/kit/components/app/pickers"
import { memo, useMemo } from "react"
import { type AgentChoice, type AgentsState, agentPerson, agentSetupHint } from "@/features/sessions"

export type RunsAsPickerProps = PickerBaseProps & {
    agents: readonly AgentChoice[]
    value: string
    onChange: (agentId: string) => void
}

export const RunsAsPicker = memo(function RunsAsPicker({ agents, value, onChange, ...picker }: RunsAsPickerProps) {
    const people = useMemo(
        () =>
            agents.map((agent) => ({
                id: agent.user_id,
                ...agentPerson(agent.user_id, agent.name),
                state: agent.runner && !agent.runner.is_online ? ("disconnected" as const) : undefined,
            })),
        [agents],
    )

    return (
        <PersonPicker
            {...picker}
            hotkey=""
            people={people}
            value={value || undefined}
            noneLabel="No agent"
            placeholder="Runs as…"
            onChange={(agentId) => onChange(agentId ?? "")}
        />
    )
})

export function runsAsName(agents: readonly AgentChoice[], agentsState: AgentsState, agentId: string) {
    if (!agentId) return undefined
    const agent = agents.find((candidate) => candidate.user_id === agentId)
    if (agent) return agent.name
    return agentsState === "ready" ? "Unavailable agent" : undefined
}

export function runsAsHint(
    workspace: string,
    agentsState: AgentsState,
    onRetryAgents: () => void,
    agents: readonly AgentChoice[],
    agentId: string,
) {
    const agent = agents.find((candidate) => candidate.user_id === agentId)
    if (agentsState === "ready" && agents.length > 0 && !agent) return undefined
    if (agent?.runner && !agent.runner.is_online) return `${agent.runner.name} is offline.`
    return agentSetupHint(workspace, agentsState, onRetryAgents, agent)
}

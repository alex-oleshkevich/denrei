import type { AgentChoice } from "./sessions-data"

export type AgentsState = "loading" | "error" | "ready"

export function agentSetupHint(
    agentsState: AgentsState,
    onRetryAgents: (() => void) | undefined,
    agent: AgentChoice | undefined,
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
    if (!agent.is_assistant && !agent.runner) return `${agent.name} has no runner. Start one with denrei-runner run.`
    return undefined
}

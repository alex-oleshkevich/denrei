import { Link } from "@tanstack/react-router"
import { closeOverlay } from "@/commands"
import type { AgentChoice } from "./sessions-data"

export type AgentsState = "loading" | "error" | "ready"

const linkClass = "underline underline-offset-2 hover:text-fg-primary"

export function agentSetupHint(
    workspace: string,
    agentsState: AgentsState,
    onRetryAgents: (() => void) | undefined,
    agent: AgentChoice | undefined,
) {
    if (agentsState === "loading") return "Loading agents…"
    if (agentsState === "error")
        return (
            <>
                Could not load agents.{" "}
                <button type="button" className={linkClass} onClick={onRetryAgents}>
                    Try again
                </button>
            </>
        )
    if (!agent)
        return (
            <>
                No agents yet.{" "}
                <Link
                    to="/$workspace/settings/agents"
                    params={{ workspace }}
                    onClick={closeOverlay}
                    className={linkClass}
                >
                    Add one in Settings → Agents
                </Link>
            </>
        )
    if (!agent.runner)
        return (
            <>
                {agent.name} has no runner.{" "}
                <Link
                    to="/$workspace/settings/runners"
                    params={{ workspace }}
                    onClick={closeOverlay}
                    className={linkClass}
                >
                    Start one with denrei-runner run
                </Link>
            </>
        )
    return undefined
}

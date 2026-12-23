import { useNavigate } from "@tanstack/react-router"
import { useWorkspaceProjects } from "@/features/projects"
import type { SessionArea } from "./SessionHeader"
import { type NewSessionInput, useAgentChoices, useStartSession } from "./sessions-data"

export function useNewSession(workspace: string, projectKey?: string, area: SessionArea = "sessions") {
    const navigate = useNavigate()
    const startSession = useStartSession(workspace)
    const { agents, agentsState, retry: onRetryAgents } = useAgentChoices(workspace)
    const { projects } = useWorkspaceProjects(workspace)
    const projectId = projects.find((project) => project.key === projectKey)?.project_id

    const onStart = async (input: NewSessionInput) => {
        const { session_id } = await startSession(input)
        const to = area === "assistant" ? "/$workspace/assistant/$session_id" : "/$workspace/sessions/$session_id"
        await navigate({ to, params: { workspace, session_id } })
    }

    return { agents, agentsState, onRetryAgents, projectId, onStart }
}

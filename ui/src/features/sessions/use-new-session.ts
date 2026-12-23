import { useNavigate } from "@tanstack/react-router"
import { useWorkspaceProjects } from "@/features/projects"
import { type NewSessionInput, useAgentChoices, useStartSession } from "./sessions-data"

export type NewSessionOptions = {
    projectKey?: string
    chatRoute?: "/$workspace/sessions/$session_id" | "/$workspace/assistant/$session_id"
}

export function useNewSession(
    workspace: string,
    { projectKey, chatRoute = "/$workspace/sessions/$session_id" }: NewSessionOptions = {},
) {
    const navigate = useNavigate()
    const startSession = useStartSession(workspace)
    const { agents, agentsState, retry: onRetryAgents } = useAgentChoices(workspace)
    const { projects } = useWorkspaceProjects(workspace)
    const projectId = projects.find((project) => project.key === projectKey)?.project_id

    const onStart = async (input: NewSessionInput) => {
        const { session_id } = await startSession(input)
        await navigate({ to: chatRoute, params: { workspace, session_id } })
    }

    return { agents, agentsState, onRetryAgents, projects, projectId, onStart }
}

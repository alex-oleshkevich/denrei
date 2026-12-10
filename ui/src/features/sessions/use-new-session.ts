import { useNavigate } from "@tanstack/react-router"
import { useWorkspaceProjects } from "@/features/projects"
import { sessionPath } from "./session-paths"
import { type NewSessionInput, useAgentChoices, useStartSession } from "./sessions-data"

export function useNewSession(workspace: string) {
    const navigate = useNavigate()
    const startSession = useStartSession(workspace)
    const { agents } = useAgentChoices(workspace)
    const { projects } = useWorkspaceProjects(workspace)

    const onStart = async (input: NewSessionInput) => {
        const { session_id } = await startSession(input)
        await navigate({ href: sessionPath(workspace, session_id) })
    }

    return { agents, projects, onStart }
}

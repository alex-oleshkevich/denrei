import { useWorkspaceProjects } from "@/features/projects"

const WIKI_LABEL = "Wiki"

type Home =
    | { status: "ready"; project_id: string | null; label: string }
    | { status: "loading" }
    | { status: "missing" }

export function useHome(workspace: string, projectKey?: string): Home {
    const { projects, isLoading } = useWorkspaceProjects(workspace)
    if (!projectKey) return { status: "ready", project_id: null, label: WIKI_LABEL }
    const project = projects.find((candidate) => candidate.key === projectKey)
    if (project) return { status: "ready", project_id: project.project_id, label: project.name }
    return { status: isLoading ? "loading" : "missing" }
}

export function useHomes(workspace: string) {
    const { projects } = useWorkspaceProjects(workspace)
    return [
        { project_id: null, label: WIKI_LABEL },
        ...projects.map((project) => ({ project_id: project.project_id, label: project.name })),
    ]
}

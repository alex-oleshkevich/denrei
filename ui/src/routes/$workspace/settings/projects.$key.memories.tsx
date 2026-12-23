import { ErrorState } from "@denrei/kit/components/app/route-states"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { createFileRoute, Link } from "@tanstack/react-router"
import { type ProjectData, useWorkspaceProjects } from "@/features/projects"
import { MemoriesPanel, type MemorySearch, parseMemorySearch, useProjectMemories } from "@/features/settings"
import { SettingsDialog } from "@/layouts/SettingsLayout"

export const Route = createFileRoute("/$workspace/settings/projects/$key/memories")({
    staticData: { title: "Project memories · Settings" },
    validateSearch: parseMemorySearch,
    component: ProjectMemoriesRoute,
})

function ProjectMemoriesRoute() {
    const { workspace, key } = Route.useParams()
    const search = Route.useSearch()
    const navigate = Route.useNavigate()
    const { projects } = useWorkspaceProjects(workspace)
    const project = projects.find((candidate) => candidate.key === key)
    if (!project) return null

    return (
        <SettingsDialog
            title="Agent memories"
            crumb={project.name}
            description="Agents read pinned memories and decisions."
        >
            <ProjectMemories
                workspace={workspace}
                project={project}
                search={search}
                onSearchChange={(next) => navigate({ search: next, replace: true })}
            />
        </SettingsDialog>
    )
}

type ProjectMemoriesProps = {
    workspace: string
    project: ProjectData
    search: MemorySearch
    onSearchChange: (next: MemorySearch) => void
}

function ProjectMemories({ workspace, project, search, onSearchChange }: ProjectMemoriesProps) {
    const { memories, isLoading, error, retry, deleteMemory } = useProjectMemories(workspace, project.project_id)

    if (error) return <ErrorState line="Could not load memories." onReload={retry} home={<Link to="/" />} />

    if (isLoading) return <Skeleton className="h-48 w-full" />

    return <MemoriesPanel memories={memories} search={search} onSearchChange={onSearchChange} onDelete={deleteMemory} />
}

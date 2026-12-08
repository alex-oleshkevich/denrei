import { ErrorState, NotFoundState } from "@denrei/kit/components/app/route-states"
import { SettingsTitle } from "@denrei/kit/components/app/settings/layout"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { createFileRoute, Link } from "@tanstack/react-router"
import { type ProjectData, useWorkspaceProjects } from "@/features/projects"
import { type FactSearch, FactsPanel, parseFactSearch, useProjectFacts } from "@/features/settings"
import { SettingsPage } from "@/layouts/SettingsLayout"
import { useWorkspaceAccess } from "@/layouts/use-live-sync"

export const Route = createFileRoute("/$workspace/settings/projects/$key_/facts")({
    validateSearch: parseFactSearch,
    component: ProjectFactsRoute,
})

function ProjectFactsRoute() {
    const { workspace, key } = Route.useParams()
    const search = Route.useSearch()
    const navigate = Route.useNavigate()
    const hasAccess = useWorkspaceAccess(workspace)
    const { projects, isLoading, error } = useWorkspaceProjects(workspace)
    const project = projects.find((candidate) => candidate.key === key)
    const home = <Link to="/" />

    if (!hasAccess) {
        return (
            <ErrorState
                line="You no longer have access to this workspace."
                onReload={() => location.reload()}
                home={home}
            />
        )
    }
    if (error) return <ErrorState line="Could not load projects." onReload={() => location.reload()} home={home} />
    if (isLoading)
        return (
            <SettingsPage>
                <Skeleton className="h-6 w-48" />
                <Skeleton className="mt-6 h-48 w-full" />
            </SettingsPage>
        )
    if (!project) return <NotFoundState home={home} />

    return (
        <ProjectFacts
            workspace={workspace}
            project={project}
            search={search}
            onSearchChange={(next) => navigate({ search: next, replace: true })}
        />
    )
}

type ProjectFactsProps = {
    workspace: string
    project: ProjectData
    search: FactSearch
    onSearchChange: (next: FactSearch) => void
}

function ProjectFacts({ workspace, project, search, onSearchChange }: ProjectFactsProps) {
    const { facts, isLoading, error, retry, createFact, updateFact, deleteFact } = useProjectFacts(
        workspace,
        project.project_id,
    )

    if (error) return <ErrorState line="Could not load facts." onReload={retry} home={<Link to="/" />} />

    return (
        <SettingsPage>
            <SettingsTitle title="Facts" description="Agents read pinned facts and decisions." />
            {isLoading ? (
                <Skeleton className="h-48 w-full" />
            ) : (
                <FactsPanel
                    facts={facts}
                    search={search}
                    onSearchChange={onSearchChange}
                    onCreate={createFact}
                    onUpdate={updateFact}
                    onDelete={deleteFact}
                />
            )}
        </SettingsPage>
    )
}

import { CollapsibleLabel } from "@denrei/kit/components/app/responsive"
import { NotFoundState } from "@denrei/kit/components/app/route-states"
import { Button } from "@denrei/kit/components/ui/button"
import { createFileRoute, Link } from "@tanstack/react-router"
import { Plus } from "lucide-react"
import { useState } from "react"
import { openOverlay } from "@/commands"
import { IssueListLoading } from "@/features/issues"
import { ProjectHeader, useWorkspaceProjects } from "@/features/projects"
import { ProjectReleases, parseReleasesSearch, ReleasesToolbar } from "@/features/releases"
import { useDocumentTitle } from "@/lib/document-title"

export const Route = createFileRoute("/$workspace/projects/$key/releases/")({
    staticData: { scrollsInside: true, createCommand: "new-release" },
    validateSearch: parseReleasesSearch,
    component: ProjectReleasesRoute,
})

function ProjectReleasesRoute() {
    const { workspace, key: routeKey } = Route.useParams()
    const key = routeKey.toUpperCase()
    useDocumentTitle(["Releases", key])
    const search = Route.useSearch()
    const navigate = Route.useNavigate()
    const [query, setQuery] = useState("")
    const { projects, isLoading } = useWorkspaceProjects(workspace)
    const project = projects.find((candidate) => candidate.key === key)
    const onSearchChange = (next: typeof search) => navigate({ to: ".", search: next, replace: true })

    if (!isLoading && !project) {
        return (
            <>
                <ProjectHeader workspace={workspace} projectKey={key} crumbs={[]} />
                <NotFoundState home={<Link to="/" />} />
            </>
        )
    }

    if (!project) {
        return (
            <>
                <ProjectHeader workspace={workspace} projectKey={key} crumbs={[{ label: "Releases" }]} />
                <IssueListLoading />
            </>
        )
    }

    return (
        <>
            <ProjectHeader
                workspace={workspace}
                projectKey={key}
                crumbs={[{ label: "Releases" }]}
                create={
                    <Button variant="ghost" onClick={() => openOverlay("createRelease")}>
                        <Plus />
                        <CollapsibleLabel>New release</CollapsibleLabel>
                    </Button>
                }
                toolbar={
                    <ReleasesToolbar
                        search={search}
                        query={query}
                        onQueryChange={setQuery}
                        onSearchChange={onSearchChange}
                    />
                }
            />
            <ProjectReleases
                key={project.project_id}
                workspace={workspace}
                project={project}
                search={search}
                query={query}
                onClearSearch={() => setQuery("")}
            />
        </>
    )
}

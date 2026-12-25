import { CollapsibleLabel } from "@denrei/kit/components/app/responsive"
import { NotFoundState } from "@denrei/kit/components/app/route-states"
import { Button } from "@denrei/kit/components/ui/button"
import { createFileRoute, Link } from "@tanstack/react-router"
import { Plus } from "lucide-react"
import { openOverlay } from "@/commands"
import { EpicsToolbar, ProjectEpics, parseEpicsSearch } from "@/features/epics"
import { IssueListLoading, useWorkspacePeople } from "@/features/issues"
import { ProjectHeader, useWorkspaceProjects } from "@/features/projects"
import { useDocumentTitle } from "@/lib/document-title"

export const Route = createFileRoute("/$workspace/projects/$key/epics/")({
    staticData: { createCommand: "new-epic" },
    validateSearch: parseEpicsSearch,
    component: ProjectEpicsRoute,
})

function ProjectEpicsRoute() {
    const { workspace, key: routeKey } = Route.useParams()
    const key = routeKey.toUpperCase()
    useDocumentTitle(["Epics", key])
    const search = Route.useSearch()
    const navigate = Route.useNavigate()
    const { projects, isLoading } = useWorkspaceProjects(workspace)
    const { people } = useWorkspacePeople(workspace)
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
                <ProjectHeader workspace={workspace} projectKey={key} crumbs={[{ label: "Epics" }]} />
                <IssueListLoading />
            </>
        )
    }

    return (
        <>
            <ProjectHeader
                workspace={workspace}
                projectKey={key}
                crumbs={[{ label: "Epics" }]}
                create={
                    <Button variant="ghost" onClick={() => openOverlay("createEpic")}>
                        <Plus />
                        <CollapsibleLabel>New epic</CollapsibleLabel>
                    </Button>
                }
                toolbar={<EpicsToolbar search={search} people={people} onSearchChange={onSearchChange} />}
            />
            <ProjectEpics workspace={workspace} project={project} search={search} onSearchChange={onSearchChange} />
        </>
    )
}

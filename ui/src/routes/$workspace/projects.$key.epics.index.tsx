import { CollapsibleLabel } from "@denrei/kit/components/app/responsive"
import { NotFoundState } from "@denrei/kit/components/app/route-states"
import { Button } from "@denrei/kit/components/ui/button"
import { createFileRoute, Link } from "@tanstack/react-router"
import { Plus } from "lucide-react"
import { useState } from "react"
import { EpicsToolbar, ProjectEpics, parseEpicsSearch } from "@/features/epics"
import { IssueListLoading, useWorkspacePeople } from "@/features/issues"
import { ProjectHeader, useWorkspaceProjects } from "@/features/projects"
import { PanelLayout } from "@/layouts/PanelLayout"

export const Route = createFileRoute("/$workspace/projects/$key/epics/")({
    validateSearch: parseEpicsSearch,
    component: ProjectEpicsRoute,
})

function ProjectEpicsRoute() {
    const { workspace, key } = Route.useParams()
    const search = Route.useSearch()
    const navigate = Route.useNavigate()
    const [isCreatingEpic, setIsCreatingEpic] = useState(false)
    const { projects, isLoading } = useWorkspaceProjects(workspace)
    const { people } = useWorkspacePeople(workspace)
    const project = projects.find((candidate) => candidate.key === key)
    const onSearchChange = (next: typeof search) => navigate({ to: ".", search: next, replace: true })

    if (!isLoading && !project) return <NotFoundState home={<Link to="/" />} />

    if (!project) {
        return (
            <PanelLayout
                header={<ProjectHeader workspace={workspace} projectKey={key} crumbs={[{ label: "Epics" }]} />}
            >
                <IssueListLoading />
            </PanelLayout>
        )
    }

    return (
        <PanelLayout
            header={
                <ProjectHeader
                    workspace={workspace}
                    projectKey={key}
                    crumbs={[{ label: "Epics" }]}
                    actions={
                        <Button variant="ghost" onClick={() => setIsCreatingEpic(true)}>
                            <Plus />
                            <CollapsibleLabel>New epic</CollapsibleLabel>
                        </Button>
                    }
                />
            }
            toolbar={<EpicsToolbar search={search} people={people} onSearchChange={onSearchChange} />}
        >
            <ProjectEpics
                workspace={workspace}
                project={project}
                search={search}
                onSearchChange={onSearchChange}
                isCreating={isCreatingEpic}
                onCreatingChange={setIsCreatingEpic}
            />
        </PanelLayout>
    )
}

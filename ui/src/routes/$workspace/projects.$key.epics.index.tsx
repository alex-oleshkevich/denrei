import { ViewHeader } from "@denrei/kit/components/app/chrome"
import { NotFoundState } from "@denrei/kit/components/app/route-states"
import { Button } from "@denrei/kit/components/ui/button"
import { createFileRoute, Link } from "@tanstack/react-router"
import { Plus } from "lucide-react"
import { useState } from "react"
import { ProjectEpics } from "@/features/epics"
import { IssueListLoading } from "@/features/issues"
import { useWorkspaceProjects } from "@/features/projects"
import { PanelLayout } from "@/layouts/PanelLayout"

export const Route = createFileRoute("/$workspace/projects/$key/epics/")({
    component: ProjectEpicsRoute,
})

function ProjectEpicsRoute() {
    const { workspace, key } = Route.useParams()
    const [isCreatingEpic, setIsCreatingEpic] = useState(false)
    const { projects, isLoading } = useWorkspaceProjects(workspace)
    const project = projects.find((candidate) => candidate.key === key)

    if (!isLoading && !project) return <NotFoundState home={<Link to="/" />} />

    if (!project) {
        return (
            <PanelLayout header={<ViewHeader title="Epics" />}>
                <IssueListLoading />
            </PanelLayout>
        )
    }

    return (
        <PanelLayout
            header={
                <ViewHeader
                    title={`${project.name} / Epics`}
                    actions={
                        <Button onClick={() => setIsCreatingEpic(true)}>
                            <Plus /> New epic
                        </Button>
                    }
                />
            }
        >
            <ProjectEpics
                workspace={workspace}
                project={project}
                isCreating={isCreatingEpic}
                onCreatingChange={setIsCreatingEpic}
            />
        </PanelLayout>
    )
}

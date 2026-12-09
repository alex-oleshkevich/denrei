import { Breadcrumb, type BreadcrumbItem, ViewHeader } from "@denrei/kit/components/app/chrome"
import { InitialMark } from "@denrei/kit/components/app/initial-mark"
import { Link } from "@tanstack/react-router"
import { BookOpen } from "lucide-react"
import { memo, type ReactNode } from "react"
import { useWorkspaceProjects } from "./projects-data"

export type ProjectHeaderProps = {
    workspace: string
    projectKey?: string
    crumbs: readonly BreadcrumbItem[]
    actions?: ReactNode
}

export const ProjectHeader = memo(function ProjectHeader({
    workspace,
    projectKey,
    crumbs,
    actions,
}: ProjectHeaderProps) {
    const { projects } = useWorkspaceProjects(workspace)
    const project = projects.find((candidate) => candidate.key === projectKey)
    const root: BreadcrumbItem = projectKey
        ? {
              id: projectKey,
              label: project?.name ?? projectKey,
              icon: project && <InitialMark name={project.name} hue={project.hue} />,
              render: (
                  <Link
                      to="/$workspace/projects/$key/$section"
                      params={{ workspace, key: projectKey, section: "issues" }}
                  />
              ),
          }
        : {
              id: "wiki",
              label: "Wiki",
              icon: <BookOpen />,
              render: <Link to="/$workspace/wiki" params={{ workspace }} />,
          }

    return <ViewHeader title={<Breadcrumb items={[root, ...crumbs]} />} actions={actions} />
})

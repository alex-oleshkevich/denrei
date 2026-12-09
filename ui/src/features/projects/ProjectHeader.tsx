import type { BreadcrumbItem } from "@denrei/kit/components/app/chrome"
import { InitialMark } from "@denrei/kit/components/app/initial-mark"
import { Link } from "@tanstack/react-router"
import { BookOpen } from "lucide-react"
import { memo } from "react"
import { ShellHeader, type ShellHeaderProps } from "@/layouts/PanelLayout"
import { useWorkspaceProjects } from "./projects-data"

export type ProjectHeaderProps = ShellHeaderProps & { workspace: string; projectKey?: string }

export const ProjectHeader = memo(function ProjectHeader({
    workspace,
    projectKey,
    crumbs,
    ...header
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

    return <ShellHeader {...header} crumbs={[root, ...crumbs]} />
})

import type { BreadcrumbItem } from "@denrei/kit/components/app/chrome"
import { InitialMark } from "@denrei/kit/components/app/initial-mark"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { Link } from "@tanstack/react-router"
import { memo } from "react"
import { ShellHeader, type ShellHeaderProps } from "@/layouts/PanelLayout"
import { ProjectSwitcher } from "./ProjectSwitcher"
import { useProjectSectionId } from "./project-sections"
import { useWorkspaceProjects } from "./projects-data"

export type ProjectHeaderProps = ShellHeaderProps & { workspace: string; projectKey?: string }

export const ProjectHeader = memo(function ProjectHeader({
    workspace,
    projectKey,
    crumbs,
    ...header
}: ProjectHeaderProps) {
    const { projects, isLoading } = useWorkspaceProjects(workspace)
    const project = projects.find((candidate) => candidate.key === projectKey)
    const sectionId = useProjectSectionId()
    const isMobile = useIsMobile()
    // On a phone, sections are siblings behind one switcher: no crumb to go back to.
    const phoneSectionId = isMobile ? sectionId : undefined
    const root: BreadcrumbItem = projectKey
        ? {
              id: projectKey,
              label: project?.name ?? projectKey,
              icon: project && <InitialMark name={project.name} hue={project.hue} />,
              render: phoneSectionId ? undefined : (
                  <Link
                      to="/$workspace/projects/$key/$section"
                      params={{ workspace, key: projectKey, section: "issues" }}
                  />
              ),
          }
        : {
              id: "wiki",
              label: "Wiki",
              render: <Link to="/$workspace/wiki" params={{ workspace }} />,
          }

    const isUnknownProject = projectKey !== undefined && !project && !isLoading

    return (
        <ShellHeader
            {...header}
            crumbs={isUnknownProject ? crumbs : [root, ...crumbs]}
            phoneTitle={
                phoneSectionId && project ? (
                    <ProjectSwitcher
                        workspace={workspace}
                        project={project}
                        projects={projects}
                        sectionId={phoneSectionId}
                    />
                ) : (
                    header.phoneTitle
                )
            }
        />
    )
})

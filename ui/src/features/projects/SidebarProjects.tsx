import { InitialMark } from "@denrei/kit/components/app/initial-mark"
import { Button } from "@denrei/kit/components/ui/button"
import { cn } from "@denrei/kit/lib/utils"
import { Link } from "@tanstack/react-router"
import { Plus } from "lucide-react"
import { memo } from "react"
import { navActiveClass, navItemClass } from "@/layouts/sidebar-nav"
import { useProjectSectionId } from "./project-sections"
import type { ProjectData } from "./projects-data"
import { useRouteProjectKey } from "./use-leave-deleted-project"

export type SidebarProjectsProps = {
    workspace: string
    projects: readonly ProjectData[]
    onNewProject: () => void
}

export const SidebarProjects = memo(function SidebarProjects({
    workspace,
    projects,
    onNewProject,
}: SidebarProjectsProps) {
    const sectionId = useProjectSectionId()
    const routeProjectKey = useRouteProjectKey()

    return (
        <section aria-label="Projects" className="mt-4 flex flex-col gap-px">
            <div className="flex h-item items-center pl-2.5 font-medium text-fg-tertiary text-meta">
                <h2>Projects</h2>
                <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="New project"
                    title="New project"
                    onClick={onNewProject}
                    className="ml-auto text-fg-tertiary hover:text-fg-primary"
                >
                    <Plus />
                </Button>
            </div>
            {projects.map((project) => {
                const isCurrent = project.key === routeProjectKey
                return (
                    <Link
                        key={project.project_id}
                        to="/$workspace/projects/$key/$section"
                        params={{ workspace, key: project.key, section: sectionId ?? "issues" }}
                        aria-current={isCurrent ? (sectionId ? "page" : "true") : undefined}
                        className={cn(navItemClass, "shrink-0", isCurrent && navActiveClass)}
                    >
                        <InitialMark name={project.name} hue={project.hue} />
                        <span title={project.name} className="truncate">
                            {project.name}
                        </span>
                    </Link>
                )
            })}
        </section>
    )
})

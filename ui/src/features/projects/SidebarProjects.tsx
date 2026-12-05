import { Plus } from "lucide-react"
import { memo } from "react"
import { Button } from "@/components/ui/button"
import { ProjectNavLink } from "./ProjectNavLink"
import type { ProjectData } from "./projects-data"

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
            {projects.map((project) => (
                <ProjectNavLink key={project.project_id} workspace={workspace} project={project} />
            ))}
        </section>
    )
})

import { InitialMark } from "@denrei/kit/components/app/initial-mark"
import { Link } from "@tanstack/react-router"
import { navItemClass } from "@/layouts/sidebar-nav"
import type { ProjectData } from "./projects-data"

export type ProjectNavLinkProps = {
    workspace: string
    project: ProjectData
}

export function ProjectNavLink({ workspace, project }: ProjectNavLinkProps) {
    return (
        <Link to="/$workspace/settings/projects/$key" params={{ workspace, key: project.key }} className={navItemClass}>
            <InitialMark name={project.name} hue={project.hue} />
            <span className="truncate">{project.name}</span>
        </Link>
    )
}

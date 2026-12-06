import { InitialMark } from "@denrei/kit/components/app/initial-mark"
import { cn } from "@denrei/kit/lib/utils"
import { Link, useParams } from "@tanstack/react-router"
import { ChevronDown, Settings } from "lucide-react"
import { useState } from "react"
import { navActiveClass, navItemClass } from "@/layouts/sidebar-nav"
import { projectSections } from "./project-sections"
import type { ProjectData } from "./projects-data"

const subItemClass = cn(navItemClass, "pl-7")

const isIssueKeyOf = (issueKey: string, projectKey: string) =>
    issueKey.startsWith(`${projectKey}-`) && /^\d+$/.test(issueKey.slice(projectKey.length + 1))

export type ProjectTreeProps = {
    workspace: string
    project: ProjectData
    revealed?: boolean
}

export function ProjectTree({ workspace, project, revealed = false }: ProjectTreeProps) {
    const routeKey = useParams({ strict: false }).key ?? ""
    const isCurrent = routeKey === project.key || isIssueKeyOf(routeKey, project.key)
    const shouldOpen = isCurrent || revealed
    const [isOpen, setIsOpen] = useState(shouldOpen)
    const [didShouldOpen, setDidShouldOpen] = useState(shouldOpen)
    if (shouldOpen !== didShouldOpen) {
        setDidShouldOpen(shouldOpen)
        if (shouldOpen) setIsOpen(true)
    }

    return (
        <>
            <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setIsOpen((open) => !open)}
                className={cn(navItemClass, isCurrent && !isOpen && navActiveClass)}
            >
                <InitialMark name={project.name} hue={project.hue} />
                <span className="truncate">{project.name}</span>
                <ChevronDown
                    className={cn(
                        "!size-3 ml-auto text-fg-quaternary transition-transform duration-150",
                        !isOpen && "-rotate-90",
                    )}
                />
            </button>
            {isOpen && (
                <>
                    {projectSections.map((section) => (
                        <Link
                            key={section.id}
                            to="/$workspace/projects/$key/$section"
                            params={{ workspace, key: project.key, section: section.id }}
                            className={subItemClass}
                        >
                            <section.icon />
                            <span className="truncate">{section.label}</span>
                        </Link>
                    ))}
                    <Link
                        to="/$workspace/settings/projects/$key"
                        params={{ workspace, key: project.key }}
                        className={subItemClass}
                    >
                        <Settings />
                        <span className="truncate">Settings</span>
                    </Link>
                </>
            )}
        </>
    )
}

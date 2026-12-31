import { BottomSheet } from "@denrei/kit/components/app/bottom-sheet"
import { InitialMark } from "@denrei/kit/components/app/initial-mark"
import { Link } from "@tanstack/react-router"
import { Check, ChevronDown, Settings } from "lucide-react"
import { useState } from "react"
import { projectSections } from "./project-sections"
import type { ProjectData } from "./projects-data"

const rowClass =
    "flex min-h-touch w-full items-center gap-3 rounded-md px-2 font-medium text-fg-primary outline-none hover:bg-band focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-inset [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-fg-tertiary"

export type ProjectSwitcherProps = {
    workspace: string
    project: ProjectData
    projects: readonly ProjectData[]
    sectionId: string
    defaultOpen?: boolean
}

export function ProjectSwitcher({ workspace, project, projects, sectionId, defaultOpen }: ProjectSwitcherProps) {
    const [isOpen, setIsOpen] = useState(defaultOpen ?? false)
    const close = () => setIsOpen(false)
    const sectionLabel = projectSections.find((section) => section.id === sectionId)?.label
    const others = projects.filter((other) => other.project_id !== project.project_id)

    return (
        <>
            <h1 className="min-w-0">
                <button
                    type="button"
                    aria-haspopup="dialog"
                    aria-expanded={isOpen}
                    aria-label={`${project.name}, ${sectionLabel}. Switch section or project`}
                    onClick={() => setIsOpen(true)}
                    className="flex h-touch max-w-full flex-col justify-center rounded-md pr-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-inset"
                >
                    <span className="flex max-w-full items-center gap-1.5 text-fg-tertiary text-meta">
                        <InitialMark name={project.name} hue={project.hue} />
                        <span className="truncate">{project.name}</span>
                    </span>
                    <span className="flex max-w-full items-center gap-1 font-medium text-fg-primary text-ui">
                        <span className="truncate">{sectionLabel}</span>
                        <ChevronDown aria-hidden className="size-3.5 shrink-0 text-fg-tertiary" />
                    </span>
                </button>
            </h1>
            <BottomSheet open={isOpen} onOpenChange={setIsOpen} title={project.name}>
                <nav aria-label="Project sections" className="flex flex-col pb-2">
                    {projectSections.map((section) => (
                        <Link
                            key={section.id}
                            to="/$workspace/projects/$key/$section"
                            params={{ workspace, key: project.key, section: section.id }}
                            aria-current={section.id === sectionId ? "page" : undefined}
                            onClick={close}
                            className={rowClass}
                        >
                            <section.icon />
                            <span className="min-w-0 flex-1 truncate">{section.label}</span>
                            {section.id === sectionId && <Check aria-hidden />}
                        </Link>
                    ))}
                    <Link
                        to="/$workspace/settings/projects/$key"
                        params={{ workspace, key: project.key }}
                        onClick={close}
                        className={rowClass}
                    >
                        <Settings />
                        <span className="truncate">Project settings</span>
                    </Link>
                </nav>
                {others.length > 0 && (
                    <nav aria-label="Projects" className="flex flex-col border-line-secondary border-t pt-2 pb-2">
                        <h2 className="px-2 py-1 font-medium text-fg-tertiary text-meta">Projects</h2>
                        {others.map((other) => (
                            <Link
                                key={other.project_id}
                                to="/$workspace/projects/$key/$section"
                                params={{ workspace, key: other.key, section: sectionId }}
                                onClick={close}
                                className={rowClass}
                            >
                                <InitialMark name={other.name} hue={other.hue} />
                                <span className="truncate">{other.name}</span>
                            </Link>
                        ))}
                    </nav>
                )}
            </BottomSheet>
        </>
    )
}

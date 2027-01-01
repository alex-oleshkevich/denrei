import { NavTabs } from "@denrei/kit/components/app/nav-tabs"
import { buttonVariants } from "@denrei/kit/components/ui/button"
import { Link } from "@tanstack/react-router"
import { Settings } from "lucide-react"
import { memo } from "react"
import { projectSections, useAddressedProject } from "./project-sections"

export type ProjectTabsProps = { workspace: string; projectKey: string; sectionId: string }

export const ProjectTabs = memo(function ProjectTabs({ workspace, projectKey, sectionId }: ProjectTabsProps) {
    const currentId = useAddressedProject().sectionId ?? sectionId
    return (
        <NavTabs
            aria-label="Project sections"
            items={projectSections.map((section) => ({
                id: section.id,
                label: section.label,
                icon: <section.icon />,
                isCurrent: section.id === currentId,
                render: (
                    <Link
                        to="/$workspace/projects/$key/$section"
                        params={{ workspace, key: projectKey, section: section.id }}
                    />
                ),
            }))}
            end={
                <Link
                    to="/$workspace/settings/projects/$key"
                    params={{ workspace, key: projectKey }}
                    aria-label="Project settings"
                    title="Project settings"
                    className={buttonVariants({ variant: "ghost", size: "icon-sm", className: "text-fg-tertiary" })}
                >
                    <Settings />
                </Link>
            }
        />
    )
})

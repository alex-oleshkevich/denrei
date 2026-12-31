import { useMatches } from "@tanstack/react-router"
import { CircleDot, FileText, Layers, LayoutGrid, MessagesSquare, Rocket, Server } from "lucide-react"

export const projectSections = [
    { id: "overview", label: "Overview", icon: LayoutGrid },
    { id: "issues", label: "Issues", icon: CircleDot },
    { id: "epics", label: "Epics", icon: Layers },
    { id: "releases", label: "Releases", icon: Rocket },
    { id: "environments", label: "Environments", icon: Server },
    { id: "pages", label: "Pages", icon: FileText },
    { id: "sessions", label: "Sessions", icon: MessagesSquare },
] as const

const SECTION_PATH = /^\/[^/]+\/projects\/[^/]+\/([^/]+)\/?$/

/** The open section, or undefined off the section screens. The location changes before the page does, so read the matches. */
export function useProjectSectionId() {
    const segment = useMatches({ select: (matches) => SECTION_PATH.exec(matches.at(-1)?.pathname ?? "")?.[1] })
    return projectSections.find((section) => section.id === segment)?.id
}

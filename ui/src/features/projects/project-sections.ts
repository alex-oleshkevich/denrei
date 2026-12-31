import { useLocation, useMatches } from "@tanstack/react-router"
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
const PROJECT_PATH = /^\/[^/]+\/(?:projects\/([^/]+)|issue\/([^/]+)-[^/-]+)/

const sectionIdOf = (pathname = "") => {
    const segment = SECTION_PATH.exec(pathname)?.[1]
    return projectSections.find((section) => section.id === segment)?.id
}

/** The section on the screen, or undefined off the section screens. */
export function useProjectSectionId() {
    return useMatches({ select: (matches) => sectionIdOf(matches.at(-1)?.pathname) })
}

/** The project and section of the address. A click changes the address before the page, so marks that follow it answer at once. */
export function useAddressedProject() {
    const sectionId = useLocation({ select: ({ pathname }) => sectionIdOf(pathname) })
    const projectKey = useLocation({
        select: ({ pathname }) => {
            const [, key, issueProjectKey] = PROJECT_PATH.exec(pathname) ?? []
            return (key ?? issueProjectKey)?.toUpperCase()
        },
    })
    return { projectKey, sectionId }
}

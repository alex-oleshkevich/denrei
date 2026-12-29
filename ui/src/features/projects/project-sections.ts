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

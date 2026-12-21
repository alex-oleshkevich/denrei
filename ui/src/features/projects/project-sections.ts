import { CircleDot, FileText, Layers, MessagesSquare, Rocket } from "lucide-react"

export const projectSections = [
    { id: "issues", label: "Issues", icon: CircleDot },
    { id: "epics", label: "Epics", icon: Layers },
    { id: "releases", label: "Releases", icon: Rocket },
    { id: "pages", label: "Pages", icon: FileText },
    { id: "sessions", label: "Sessions", icon: MessagesSquare },
] as const

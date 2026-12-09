import { BookOpen, Inbox, LayoutGrid, UserRound } from "lucide-react"

export const navItemClass =
    "flex h-item w-full items-center gap-2.5 rounded-lg px-2.5 font-medium text-fg-tertiary text-ui outline-none transition-colors duration-150 hover:bg-band hover:text-fg-secondary hover:duration-0 focus-visible:ring-2 focus-visible:ring-focus data-[status=active]:bg-selected data-[status=active]:text-fg-primary [&_svg]:size-3.5 [&_svg]:shrink-0"
export const navActiveClass = "bg-selected text-fg-primary hover:bg-selected hover:text-fg-primary"

export const primaryLinks = [
    { to: "/$workspace/inbox", label: "Inbox", icon: Inbox },
    { to: "/$workspace/my-issues", label: "My issues", icon: UserRound },
    { to: "/$workspace/views", label: "Views", icon: LayoutGrid },
    { to: "/$workspace/wiki", label: "Wiki", icon: BookOpen },
] as const

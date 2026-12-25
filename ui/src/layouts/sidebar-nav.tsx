import { cn } from "@denrei/kit/lib/utils"
import { Link, type LinkProps, useMatchRoute } from "@tanstack/react-router"
import { BookOpen, Inbox, LayoutTemplate, MessagesSquare, Repeat2, Sparkles, Workflow } from "lucide-react"

const navBaseClass =
    "flex h-nav w-full items-center gap-2.5 rounded-[7px] px-2.5 font-medium text-fg-tertiary text-ui outline-none transition-colors duration-150 hover:bg-band hover:text-fg-secondary hover:duration-0 focus-visible:ring-2 focus-visible:ring-focus [&_svg]:size-3.5 [&_svg]:shrink-0"
export const navItemClass = cn(
    navBaseClass,
    "data-[status=active]:bg-selected data-[status=active]:font-[560] data-[status=active]:text-primary",
)
export const navActiveClass = "bg-selected font-[560] text-primary hover:bg-selected hover:text-primary"

export const primaryLinks = [
    { to: "/$workspace/inbox", label: "Inbox", icon: Inbox },
    { to: "/$workspace/sessions", label: "Sessions", icon: MessagesSquare },
    { to: "/$workspace/assistant", label: "Assistant", icon: Sparkles },
    { to: "/$workspace/loops", label: "Loops", icon: Repeat2 },
    { to: "/$workspace/plans", label: "Plans", icon: Workflow },
    { to: "/$workspace/mockups", label: "Mockups", icon: LayoutTemplate },
    { to: "/$workspace/wiki", label: "Wiki", icon: BookOpen },
] as const

type NavLinkProps = Pick<LinkProps, "to" | "params" | "children"> & { className?: string }

export function NavLink({ to, params, className, children }: NavLinkProps) {
    const isActive = Boolean(useMatchRoute()({ to, params, fuzzy: true }))

    return (
        <Link
            to={to}
            params={params}
            aria-current={isActive ? "page" : undefined}
            className={cn(navBaseClass, isActive && navActiveClass, className)}
        >
            {children}
        </Link>
    )
}

import { cn } from "@denrei/kit/lib/utils"
import { Link, type LinkProps, useMatchRoute } from "@tanstack/react-router"
import { BookOpen, LayoutGrid, LayoutTemplate, MessagesSquare, Repeat2, Sparkles, Workflow } from "lucide-react"

const navBaseClass =
    "press-row flex h-nav w-full items-center gap-2.5 rounded-[7px] px-2.5 font-medium text-fg-tertiary text-ui outline-none transition-colors duration-150 hover:bg-band hover:text-fg-secondary hover:duration-0 focus-visible:ring-2 focus-visible:ring-focus [&_svg]:size-3.5 [&_svg]:shrink-0"
export const navItemClass = cn(
    navBaseClass,
    "data-[status=active]:bg-selected data-[status=active]:font-[560] data-[status=active]:text-primary",
)
export const navActiveClass = "bg-selected font-[560] text-primary hover:bg-selected hover:text-primary"

export const primaryLinks = [
    { to: "/$workspace/", label: "Overview", icon: LayoutGrid, fuzzy: false },
    { to: "/$workspace/sessions", label: "Sessions", icon: MessagesSquare, fuzzy: true },
    { to: "/$workspace/assistant", label: "Assistant", icon: Sparkles, fuzzy: true },
    { to: "/$workspace/loops", label: "Loops", icon: Repeat2, fuzzy: true },
    { to: "/$workspace/plans", label: "Plans", icon: Workflow, fuzzy: true },
    { to: "/$workspace/mockups", label: "Mockups", icon: LayoutTemplate, fuzzy: true },
    { to: "/$workspace/wiki", label: "Wiki", icon: BookOpen, fuzzy: true },
] as const

type NavLinkProps = Pick<LinkProps, "to" | "params" | "children"> & { className?: string; fuzzy?: boolean }

export function NavLink({ to, params, className, fuzzy = true, children }: NavLinkProps) {
    const isActive = Boolean(useMatchRoute()({ to, params, fuzzy }))

    return (
        <Link
            to={to}
            params={params}
            activeOptions={{ exact: !fuzzy }}
            aria-current={isActive ? "page" : undefined}
            className={cn(navBaseClass, isActive && navActiveClass, className)}
        >
            {children}
        </Link>
    )
}

import { cn } from "@denrei/kit/lib/utils"
import { Link } from "@tanstack/react-router"
import { Plus } from "lucide-react"
import { memo } from "react"
import { pageLink } from "@/lib/page-path"
import { PageIcon } from "./PageIcon"
import type { PageCrumbData } from "./pages-data"

const chip =
    "flex h-control min-w-0 max-w-[220px] items-center gap-1.5 rounded-md px-2 text-ui transition-colors duration-150 hover:bg-band hover:duration-0"

export type SubpagesProps = {
    workspace: string
    pages: readonly PageCrumbData[]
    onAdd: () => void
}

export const Subpages = memo(function Subpages({ workspace, pages, onAdd }: SubpagesProps) {
    return (
        <nav
            aria-label="Subpages"
            className={cn(
                "-ml-2 mt-1 flex flex-wrap items-center gap-1",
                pages.length === 0 &&
                    "opacity-0 transition-opacity duration-150 focus-within:opacity-100 group-hover/title:opacity-100 group-hover/title:duration-0",
            )}
        >
            {pages.map((page) => (
                <Link
                    key={page.page_id}
                    {...pageLink(workspace, page)}
                    className={cn(chip, "bg-well text-fg-secondary hover:text-fg-primary")}
                >
                    <PageIcon icon={page.icon} />
                    <span className="truncate">{page.title || "Untitled"}</span>
                </Link>
            ))}
            <button type="button" onClick={onAdd} className={cn(chip, "text-fg-tertiary hover:text-fg-secondary")}>
                <Plus aria-hidden className="size-3.5 shrink-0" />
                Add subpage
            </button>
        </nav>
    )
})

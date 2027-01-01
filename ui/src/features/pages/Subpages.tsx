import { cn } from "@denrei/kit/lib/utils"
import { Link } from "@tanstack/react-router"
import { Plus } from "lucide-react"
import { memo } from "react"
import { pageLink } from "@/lib/page-path"
import { PageIcon } from "./PageIcon"
import type { PageCrumbData } from "./pages-data"

const row =
    "press-row flex min-h-item max-md:items-center w-full min-w-0 items-start gap-2 rounded-md px-2 py-1.5 text-left text-ui max-md:text-row transition-colors duration-150 hover:bg-band hover:duration-0"

export type SubpagesProps = {
    workspace: string
    pages: readonly PageCrumbData[]
    onAdd: () => void
}

export const Subpages = memo(function Subpages({ workspace, pages, onAdd }: SubpagesProps) {
    return (
        <nav aria-label="Subpages" className="-mx-2 mt-8 flex flex-col">
            {pages.map((page) => (
                <Link
                    key={page.page_id}
                    {...pageLink(workspace, page)}
                    className={cn(row, "text-fg-secondary hover:text-fg-primary")}
                >
                    <PageIcon icon={page.icon} />
                    <span className="min-w-0 break-words">{page.title || "Untitled"}</span>
                </Link>
            ))}
            <button
                type="button"
                onClick={onAdd}
                className={cn(row, "items-center text-fg-tertiary hover:text-fg-secondary")}
            >
                <Plus aria-hidden className="size-3.5 shrink-0" />
                Add subpage
            </button>
        </nav>
    )
})

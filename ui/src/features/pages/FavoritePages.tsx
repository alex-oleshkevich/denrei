import { Link } from "@tanstack/react-router"
import { FileText } from "lucide-react"
import { memo } from "react"
import { navItemClass } from "@/layouts/sidebar-nav"
import { pageLink } from "@/lib/page-path"
import type { PageSummaryData } from "./pages-data"

export type FavoritePagesProps = { workspace: string; pages: readonly PageSummaryData[] }

export const FavoritePages = memo(function FavoritePages({ workspace, pages }: FavoritePagesProps) {
    if (pages.length === 0) return null
    return (
        <section aria-label="Favorites" className="mt-4 flex flex-col gap-px">
            <h2 className="flex h-item items-center pl-2.5 font-medium text-fg-tertiary text-meta">Favorites</h2>
            {pages.map((page) => (
                <Link key={page.page_id} {...pageLink(workspace, page)} className={navItemClass}>
                    <span aria-hidden className="grid size-4 shrink-0 place-items-center text-glyph-sm">
                        {page.icon ?? <FileText />}
                    </span>
                    <span className="truncate">{page.title || "Untitled"}</span>
                </Link>
            ))}
        </section>
    )
})

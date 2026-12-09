import { ListRow } from "@denrei/kit/components/app/list"
import { RowColumn } from "@denrei/kit/components/app/responsive"
import { Button } from "@denrei/kit/components/ui/button"
import { cn } from "@denrei/kit/lib/utils"
import { FileText } from "lucide-react"
import { memo, type ReactElement } from "react"
import { RowTitleLink } from "@/features/issues"
import { ago, formatDate } from "@/lib/dates"
import type { PageSummaryData } from "./pages-data"

export const PAGE_UPDATED_COLUMN = "w-20 shrink-0 text-right"

function PageIcon({ icon }: { icon: string | null }) {
    return (
        <span aria-hidden className="grid size-5 shrink-0 place-items-center text-glyph-sm">
            {icon ?? <FileText className="size-4 text-fg-tertiary" />}
        </span>
    )
}

export type PageRowProps = { page: PageSummaryData; link: ReactElement }

export const PageRow = memo(function PageRow({ page, link }: PageRowProps) {
    const title = page.title || "Untitled"
    return (
        <ListRow>
            <PageIcon icon={page.icon} />
            <RowTitleLink link={link} className="flex-1 truncate text-fg-primary">
                <span title={title}>{title}</span>
            </RowTitleLink>
            <span className={cn("tabular text-fg-tertiary text-meta", PAGE_UPDATED_COLUMN)}>
                {ago(page.updated_at)}
            </span>
        </ListRow>
    )
})

export type TrashedPageRowProps = {
    page: PageSummaryData
    onRestore: (page_id: string) => void
    onDeleteForever: (page: PageSummaryData) => void
}

export const TrashedPageRow = memo(function TrashedPageRow({ page, onRestore, onDeleteForever }: TrashedPageRowProps) {
    const title = page.title || "Untitled"
    return (
        <ListRow>
            <PageIcon icon={page.icon} />
            <span title={title} className="min-w-0 flex-1 truncate text-fg-tertiary">
                {title}
            </span>
            {page.deleted_at && (
                <RowColumn priority={1}>
                    <span className="shrink-0 text-fg-tertiary text-meta">Deleted {formatDate(page.deleted_at)}</span>
                </RowColumn>
            )}
            <Button variant="ghost" size="sm" aria-label={`Restore ${title}`} onClick={() => onRestore(page.page_id)}>
                Restore
            </Button>
            <Button
                variant="ghost"
                size="sm"
                aria-label={`Delete forever ${title}`}
                onClick={() => onDeleteForever(page)}
            >
                Delete forever
            </Button>
        </ListRow>
    )
})

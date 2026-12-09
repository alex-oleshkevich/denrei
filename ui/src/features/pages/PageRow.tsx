import { ListRow } from "@denrei/kit/components/app/list"
import { RowColumn } from "@denrei/kit/components/app/responsive"
import { RowMenu, type RowMenuAction } from "@denrei/kit/components/app/row-menu"
import { Button } from "@denrei/kit/components/ui/button"
import { cn } from "@denrei/kit/lib/utils"
import { Link } from "@tanstack/react-router"
import { ChevronRight, Plus } from "lucide-react"
import { type ComponentProps, memo } from "react"
import { RowTitleLink } from "@/features/issues"
import { compactAgo, formatDate } from "@/lib/dates"
import { pageLink } from "@/lib/page-path"
import { PageIcon } from "./PageIcon"
import type { DropZone } from "./page-tree"
import type { PageSummaryData } from "./pages-data"

const INDENT_PX = 20
const PAGE_ACTIONS_COLUMN = "w-16 shrink-0"

export type PageRowProps = Omit<ComponentProps<"div">, "title" | "children"> & {
    page: PageSummaryData
    workspace: string
    depth?: number
    hasChildren?: boolean
    expanded?: boolean
    parentPath?: string
    dragging?: boolean
    dropZone?: DropZone
    dragHandle?: ComponentProps<"button">
    canMoveUp?: boolean
    canMoveDown?: boolean
    onToggleExpand?: (page_id: string) => void
    onAddSubpage?: (page_id: string) => void
    onMove?: (page_id: string, delta: -1 | 1) => void
}

export const PageRow = memo(function PageRow({
    page,
    workspace,
    depth = 0,
    hasChildren = false,
    expanded = false,
    parentPath,
    dragging,
    dropZone,
    dragHandle,
    canMoveUp,
    canMoveDown,
    onToggleExpand,
    onAddSubpage,
    onMove,
    className,
    ...props
}: PageRowProps) {
    const title = page.title || "Untitled"
    const getActions = (): RowMenuAction[] => [
        ...(onAddSubpage ? [{ id: "subpage", label: "New subpage", onSelect: () => onAddSubpage(page.page_id) }] : []),
        ...(canMoveUp && onMove ? [{ id: "up", label: "Move up", onSelect: () => onMove(page.page_id, -1) }] : []),
        ...(canMoveDown && onMove ? [{ id: "down", label: "Move down", onSelect: () => onMove(page.page_id, 1) }] : []),
    ]
    return (
        <ListRow
            className={cn(
                dragging && "z-10 bg-band shadow-medium",
                dropZone === "inside" && "bg-selected ring-1 ring-brand ring-inset",
                className,
            )}
            data-drop-zone={dropZone}
            {...props}
        >
            {(dropZone === "before" || dropZone === "after") && (
                <span
                    aria-hidden
                    style={{ marginLeft: depth * INDENT_PX }}
                    className={cn(
                        "pointer-events-none absolute inset-x-4 z-20 h-0.5 bg-brand",
                        dropZone === "before" ? "top-0" : "bottom-0",
                    )}
                />
            )}
            <span className="flex min-w-0 flex-1 items-center gap-1.5" style={{ paddingLeft: depth * INDENT_PX }}>
                {hasChildren ? (
                    <button
                        type="button"
                        aria-label={`${expanded ? "Collapse" : "Expand"} ${title}`}
                        aria-expanded={expanded}
                        onClick={() => onToggleExpand?.(page.page_id)}
                        className="relative z-[1] grid size-5 shrink-0 place-items-center rounded-md text-fg-tertiary hover:bg-band hover:text-fg-primary"
                    >
                        <ChevronRight className={cn("size-3.5", expanded && "rotate-90")} />
                    </button>
                ) : (
                    <span aria-hidden className="size-5 shrink-0" />
                )}
                {dragHandle ? (
                    <button
                        type="button"
                        aria-label={`Drag to reorder ${title}`}
                        title="Drag to reorder"
                        {...dragHandle}
                        tabIndex={-1}
                        className="relative z-[1] shrink-0 cursor-grab touch-none rounded-md active:cursor-grabbing"
                    >
                        <PageIcon icon={page.icon} />
                    </button>
                ) : (
                    <PageIcon icon={page.icon} />
                )}
                <RowTitleLink link={<Link {...pageLink(workspace, page)} />} className="truncate text-fg-primary">
                    <span title={title}>{title}</span>
                </RowTitleLink>
                {parentPath && <span className="min-w-0 truncate text-fg-tertiary">in {parentPath}</span>}
            </span>
            <RowColumn priority={2}>
                <span className="tabular w-[6ch] shrink-0 whitespace-nowrap text-right text-fg-secondary text-meta">
                    {compactAgo(page.updated_at)}
                </span>
            </RowColumn>
            <span
                className={cn(
                    "relative z-[1] flex items-center justify-end opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 has-data-popup-open:opacity-100",
                    PAGE_ACTIONS_COLUMN,
                )}
            >
                {onAddSubpage && (
                    <>
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Add subpage to ${title}`}
                            title="Add subpage"
                            className="text-fg-tertiary hover:text-fg-primary"
                            onClick={() => onAddSubpage(page.page_id)}
                        >
                            <Plus />
                        </Button>
                        <RowMenu getActions={getActions} label={`Actions for ${title}`} />
                    </>
                )}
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

import { ListRow, RowTitleLink, TwoLineRow } from "@denrei/kit/components/app/list"
import { RowColumn } from "@denrei/kit/components/app/responsive"
import { RowMenu, type RowMenuAction } from "@denrei/kit/components/app/row-menu"
import { Button } from "@denrei/kit/components/ui/button"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { cn } from "@denrei/kit/lib/utils"
import { Link } from "@tanstack/react-router"
import { ChevronRight, Plus } from "lucide-react"
import type { ComponentProps } from "react"
import { type CommandContext, commandActions } from "@/commands"
import { type FocusedIdSetter, useRowFocus } from "@/features/trash"
import { withContextMenu } from "@/hoc/withContextMenu"
import { ago, compactAgo, formatDate } from "@/lib/dates"
import { pageLink } from "@/lib/page-path"
import { PageIcon } from "./PageIcon"
import type { DropZone } from "./page-tree"
import type { PageSummaryData } from "./pages-data"

const INDENT_PX = 20
const PHONE_INDENT_PX = 16
const PHONE_ROW_PADDING_PX = 16
const PHONE_MAX_DEPTH = 3
const PAGE_ACTIONS_COLUMN = "w-16 shrink-0"

export type PageRowProps = Omit<ComponentProps<"div">, "title" | "children"> & {
    page: PageSummaryData
    workspace: string
    depth?: number
    hasChildren?: boolean
    expanded?: boolean
    parentPath?: string
    reservesExpander?: boolean
    dragging?: boolean
    dropZone?: DropZone
    dragHandle?: ComponentProps<"button">
    onToggleExpand?: (page_id: string) => void
    onAddSubpage?: (page_id: string) => void
    getActions?: (page: PageSummaryData) => readonly RowMenuAction[]
}

function PageRowView({
    page,
    workspace,
    depth = 0,
    hasChildren = false,
    expanded = false,
    parentPath,
    reservesExpander = false,
    dragging,
    dropZone,
    dragHandle,
    onToggleExpand,
    onAddSubpage,
    getActions,
    className,
    ...props
}: PageRowProps) {
    const title = page.title || "Untitled"
    const isMobile = useIsMobile()
    if (isMobile) {
        const updated = `Updated ${ago(page.updated_at)}`
        return (
            <TwoLineRow
                title={title}
                meta={parentPath ? `${updated} · in ${parentPath}` : updated}
                style={{ paddingLeft: PHONE_ROW_PADDING_PX + Math.min(depth, PHONE_MAX_DEPTH) * PHONE_INDENT_PX }}
                icon={
                    <span className="flex items-center gap-1">
                        {hasChildren ? (
                            <button
                                type="button"
                                aria-label={`${expanded ? "Collapse" : "Expand"} ${title}`}
                                aria-expanded={expanded}
                                onClick={() => onToggleExpand?.(page.page_id)}
                                className="press-shrink relative z-[1] -ml-2 grid h-touch w-8 shrink-0 place-items-center rounded-md text-fg-tertiary"
                            >
                                <ChevronRight className={cn("size-4", expanded && "rotate-90")} />
                            </button>
                        ) : (
                            reservesExpander && <span aria-hidden className="-ml-2 w-8 shrink-0" />
                        )}
                        <PageIcon icon={page.icon} />
                    </span>
                }
                render={<Link {...pageLink(workspace, page)} />}
                trailing={getActions && <RowMenu getActions={() => getActions(page)} label={`Actions for ${title}`} />}
                {...props}
            />
        )
    }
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
                        className="press-shrink relative z-[1] grid size-5 shrink-0 place-items-center rounded-md text-fg-tertiary hover:bg-band hover:text-fg-primary"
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
                )}
                {getActions && <RowMenu getActions={() => getActions(page)} label={`Actions for ${title}`} />}
            </span>
        </ListRow>
    )
}

export const PageRow = withContextMenu(PageRowView, ({ page, getActions }) => getActions?.(page) ?? [])

const TRASH_COMMAND_IDS = ["page-restore", "page-delete-forever"]

export type TrashedPageRowProps = Omit<ComponentProps<"div">, "title" | "children"> & {
    page: PageSummaryData
    onRestore: (page_id: string) => void
    onDeleteForever: (page: PageSummaryData) => void
    setFocusedId?: FocusedIdSetter
}

export const trashedPageContext = ({
    page,
    onRestore,
    onDeleteForever,
}: Pick<TrashedPageRowProps, "page" | "onRestore" | "onDeleteForever">): CommandContext => ({
    page: {
        title: page.title || "Untitled",
        isTrashed: true,
        restore: () => onRestore(page.page_id),
        deleteForever: () => onDeleteForever(page),
    },
})

const trashedPageActions = (props: TrashedPageRowProps) => commandActions(TRASH_COMMAND_IDS, trashedPageContext(props))

function TrashedPageRowView({ page, onRestore, onDeleteForever, setFocusedId, ...props }: TrashedPageRowProps) {
    const rowFocus = useRowFocus(page.page_id, setFocusedId)
    const title = page.title || "Untitled"
    const isMobile = useIsMobile()
    if (isMobile) {
        return (
            <TwoLineRow
                {...props}
                {...rowFocus}
                title={title}
                meta={page.deleted_at && `Deleted ${formatDate(page.deleted_at)}`}
                icon={<PageIcon icon={page.icon} />}
                trailing={
                    <RowMenu
                        label={`Actions for ${title}`}
                        getActions={() => trashedPageActions({ page, onRestore, onDeleteForever })}
                    />
                }
            />
        )
    }
    return (
        <ListRow {...props} {...rowFocus}>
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
}

export const TrashedPageRow = withContextMenu(TrashedPageRowView, trashedPageActions)

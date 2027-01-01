import { ListRow, RowTitleLink, TwoLineRow } from "@denrei/kit/components/app/list"
import { RowColumn } from "@denrei/kit/components/app/responsive"
import type { RowMenuAction } from "@denrei/kit/components/app/row-menu"
import { Button } from "@denrei/kit/components/ui/button"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import type { ComponentProps, ReactElement, ReactNode } from "react"
import { withContextMenu } from "@/hoc/withContextMenu"
import { formatDate } from "@/lib/dates"
import type { TrashItem } from "./TrashList"
import { type FocusedIdSetter, useRowFocus } from "./use-row-focus"

export type TrashRowData = {
    id: string
    title: string
    /** The issue key. */
    code?: string
    icon: ReactNode
    deleted_at: string
    link?: ReactElement
}

export type TrashRowProps = Omit<ComponentProps<"div">, "children"> & {
    item: TrashItem
    getActions: (item: TrashItem) => readonly RowMenuAction[]
    setFocusedId?: FocusedIdSetter
}

function TrashRowView({ item, getActions, setFocusedId, ...props }: TrashRowProps) {
    const { title, code, icon, link } = item
    const deleted = `Deleted ${formatDate(item.deleted_at)}`
    const isMobile = useIsMobile()
    const rowFocus = useRowFocus(item.id, setFocusedId)
    const buttons = getActions(item).map(
        (action) =>
            "onSelect" in action && (
                <Button
                    key={action.id}
                    variant="ghost"
                    size="sm"
                    aria-label={`${action.label} ${title}`}
                    onClick={action.onSelect}
                >
                    {action.label}
                </Button>
            ),
    )

    if (isMobile) {
        return (
            <TwoLineRow
                {...props}
                {...rowFocus}
                title={title}
                meta={code ? `${code} · ${deleted}` : deleted}
                icon={icon}
                render={link}
                trailing={buttons}
            />
        )
    }
    return (
        <ListRow {...props} {...rowFocus}>
            {code && (
                <RowColumn priority={1}>
                    <span className="tabular min-w-[9ch] shrink-0 whitespace-nowrap text-fg-tertiary text-meta">
                        {code}
                    </span>
                </RowColumn>
            )}
            {icon}
            <RowTitleLink link={link} title={title} className="flex-1 truncate">
                {title}
            </RowTitleLink>
            <RowColumn priority={1}>
                <span className="shrink-0 text-fg-tertiary text-meta">{deleted}</span>
            </RowColumn>
            <span className="relative z-[1] flex shrink-0">{buttons}</span>
        </ListRow>
    )
}

export const TrashRow = withContextMenu(TrashRowView, ({ item, getActions }) => getActions(item))

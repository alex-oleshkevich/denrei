import { BlockState } from "@denrei/kit/components/app/block-state"
import { EmptyState } from "@denrei/kit/components/app/chrome"
import { Trash2 } from "lucide-react"
import { type ReactNode, useCallback, useMemo, useState } from "react"
import { type CommandContext, commandActions, usePageCommandContext } from "@/commands"
import { GroupedRows } from "@/features/releases/grouped-rows"
import { TrashRow, type TrashRowData } from "./TrashRow"

const TRASH_RETENTION_DAYS = 30
const RESTORE_COMMAND_IDS = ["issue-restore", "epic-restore"]

/** A row's `context` is what its Restore command runs on, from the row and from ⌘K. */
export type TrashItem = TrashRowData & { context: CommandContext }

export type TrashListProps = {
    label: string
    items: readonly TrashItem[]
    isLoading?: boolean
    error?: string
    onRetry: () => void
    /** Shown in place of the empty trash when filters hide every item. */
    noMatch?: ReactNode
}

export function TrashList({ label, items, isLoading, error, onRetry, noMatch }: TrashListProps) {
    const [focusedId, setFocusedId] = useState<string>()
    const rows = useMemo(() => items.map((item) => ({ type: "row" as const, key: item.id, row: item })), [items])
    const focused = items.find((item) => item.id === focusedId)
    const getActions = useCallback((item: TrashItem) => commandActions(RESTORE_COMMAND_IDS, item.context), [])

    return (
        <BlockState
            error={error}
            errorTitle="Could not load the trash"
            onRetry={onRetry}
            isLoading={isLoading}
            loadingLabel="Loading the trash"
            empty={items.length === 0 && (noMatch || <TrashEmpty />)}
        >
            <GroupedRows
                label={label}
                items={rows}
                renderRow={(item, props) => (
                    <TrashRow {...props} item={item} getActions={getActions} onFocus={() => setFocusedId(item.id)} />
                )}
            />
            {focused && <FocusedTrashItem context={focused.context} />}
        </BlockState>
    )
}

function FocusedTrashItem({ context }: Pick<TrashItem, "context">) {
    usePageCommandContext(context)
    return null
}

export function TrashEmpty() {
    return (
        <EmptyState
            icon={<Trash2 />}
            title="Trash is empty"
            description={`Deleted items stay here for ${TRASH_RETENTION_DAYS} days.`}
        />
    )
}

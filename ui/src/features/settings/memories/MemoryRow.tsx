import { ListRow } from "@denrei/kit/components/app/list"
import { Pill } from "@denrei/kit/components/app/pills"
import { RowColumn } from "@denrei/kit/components/app/responsive"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { cn } from "@denrei/kit/lib/utils"
import { Pin } from "lucide-react"
import { memo } from "react"
import type { MemoryData } from "./memories-data"

export type MemoryRowProps = {
    memory: MemoryData
    onDelete: (memory: MemoryData) => void
}

const sourceLabel = (memory: MemoryData) => {
    const { source } = memory
    if (source?.kind === "epic") return source.title
    return source?.key
}

export const MemoryRow = memo(function MemoryRow({ memory, onDelete }: MemoryRowProps) {
    const isReplaced = memory.superseded_by !== null

    return (
        <ListRow className={cn(isReplaced && "text-fg-tertiary")}>
            {memory.is_pinned && <Pin aria-label="Pinned" className="size-3.5 shrink-0 text-fg-tertiary" />}
            <span title={memory.text} className={cn("min-w-0 flex-1 truncate", !isReplaced && "text-fg-primary")}>
                {memory.text}
            </span>
            {isReplaced && <Pill>Replaced</Pill>}
            <RowColumn priority={1}>
                <span className="w-24 shrink-0 truncate text-fg-tertiary text-meta">{sourceLabel(memory)}</span>
            </RowColumn>
            <RowColumn priority={2}>
                <span className="w-24 shrink-0 truncate text-fg-tertiary text-meta">{memory.author.name}</span>
            </RowColumn>
            <RowMenu
                label={`Actions for ${memory.text}`}
                getActions={() => [
                    { id: "delete", label: "Delete…", destructive: true, onSelect: () => onDelete(memory) },
                ]}
            />
        </ListRow>
    )
})

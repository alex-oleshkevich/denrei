import { ListRow } from "@denrei/kit/components/app/list"
import { Pill } from "@denrei/kit/components/app/pills"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { cn } from "@denrei/kit/lib/utils"
import { Pin } from "lucide-react"
import { memo } from "react"
import type { MemoryData } from "./memories-data"

export type MemoryRowProps = {
    memory: MemoryData
    onDelete: (memory: MemoryData) => void
}

export const MemoryRow = memo(function MemoryRow({ memory, onDelete }: MemoryRowProps) {
    const isReplaced = memory.superseded_by !== null

    return (
        <ListRow className={cn("h-auto min-h-row py-2", isReplaced && "text-fg-tertiary")}>
            <span className={cn("min-w-0 flex-1 break-words", !isReplaced && "text-fg-primary")}>{memory.text}</span>
            {isReplaced && <Pill>Replaced</Pill>}
            {memory.is_pinned && <Pin aria-label="Pinned" className="size-3.5 shrink-0 text-fg-tertiary" />}
            <RowMenu
                label={`Actions for ${memory.text}`}
                getActions={() => [
                    { id: "delete", label: "Delete…", destructive: true, onSelect: () => onDelete(memory) },
                ]}
            />
        </ListRow>
    )
})

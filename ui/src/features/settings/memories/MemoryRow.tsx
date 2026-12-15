import { ListRow } from "@denrei/kit/components/app/list"
import { Pill } from "@denrei/kit/components/app/pills"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { ShowMore } from "@denrei/kit/components/app/show-more"
import { cn } from "@denrei/kit/lib/utils"
import { Pin } from "lucide-react"
import { memo } from "react"
import type { MemoryData } from "./memories-data"
import { MEMORY_KIND_NAME } from "./memory-kinds"

export type MemoryRowProps = {
    memory: MemoryData
    onDelete: (memory: MemoryData) => void
}

export const MemoryRow = memo(function MemoryRow({ memory, onDelete }: MemoryRowProps) {
    const isReplaced = memory.superseded_by !== null

    return (
        <ListRow className={cn("h-auto min-h-row py-2", isReplaced && "text-fg-tertiary")}>
            <div className="flex min-w-0 flex-1 flex-col items-start">
                <div className={cn("w-full", !isReplaced && "text-fg-primary")}>
                    <ShowMore lines={3} className="break-words">
                        {memory.text}
                    </ShowMore>
                </div>
                <span className="text-fg-tertiary text-meta">
                    {MEMORY_KIND_NAME[memory.kind]} · {memory.author.name}
                </span>
            </div>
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

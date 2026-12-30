import { cn } from "@denrei/kit/lib/utils"
import type { BoardItem } from "../board-data"
import { InlineText } from "./InlineText"
import { hueStyle, tintedBackground } from "./item-style"
import { textStyle } from "./text-style"

export type BoardItemProps = { item: BoardItem; isSelected: boolean }

export function StickyNote({ item: { plan_item_id, body }, isSelected }: BoardItemProps) {
    return (
        <div
            className={cn(
                "flex min-w-0 flex-1 items-center rounded-md p-4 text-fg-primary shadow-card",
                tintedBackground,
                isSelected && "ring-2 ring-focus",
            )}
            style={hueStyle(body.hue ?? "amber")}
        >
            <InlineText
                id={plan_item_id}
                text={body.text ?? ""}
                label="Text of the sticky note"
                placeholder="Write a note"
                className={cn("w-full", textStyle(body))}
            />
        </div>
    )
}

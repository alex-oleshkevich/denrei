import { cn } from "@denrei/kit/lib/utils"
import type { ReactNode } from "react"
import type { BoardShape } from "@/commands/plan-board-commands"
import { InlineText } from "./InlineText"
import { hueStyle, tintedBackground, tintedFill } from "./item-style"
import type { BoardItemProps } from "./StickyNote"
import { textStyle } from "./text-style"

/** Shapes with straight or round sides that a border can draw. */
const borderClass: Partial<Record<BoardShape, string>> = {
    box: "rounded-xs px-4",
    step: "rounded-lg px-4",
    actor: "rounded-full px-6",
}

/** The other shapes, in a box of 100 by 100 that is stretched to the size of the item. */
const outlines: Partial<Record<BoardShape, ReactNode>> = {
    ellipse: <ellipse cx="50" cy="50" rx="49.5" ry="49" />,
    decision: <path d="M50,0.5 99.5,50 50,99.5 0.5,50Z" />,
    triangle: <path d="M50,1 99.5,99 0.5,99Z" />,
    io: <path d="M15,1 99.5,1 85,99 0.5,99Z" />,
    data: (
        <>
            <path d="M0.5,13a49.5,12 0 0 1 99,0V87a49.5,12 0 0 1 -99,0Z" />
            <path d="M0.5,13a49.5,12 0 0 0 99,0" />
        </>
    ),
}

const paddingClass: Partial<Record<BoardShape, string>> = {
    ellipse: "px-[14%]",
    decision: "px-[20%] py-5",
    triangle: "px-[20%] pt-9",
    io: "px-[18%]",
    data: "px-4 pt-6",
}

export function ShapeItem({ item: { plan_item_id, body }, isSelected }: BoardItemProps) {
    const { shape = "box", hue, text = "" } = body
    const outline = outlines[shape]
    return (
        <div
            className={cn(
                "relative flex min-w-0 flex-1 items-center py-2 text-fg-primary",
                outline
                    ? [paddingClass[shape], isSelected && "rounded-xs ring-2 ring-focus"]
                    : [
                          "border",
                          borderClass[shape],
                          hue ? ["border-(--item-hue)", tintedBackground] : "border-fg-quaternary bg-panel",
                          isSelected && "ring-2 ring-focus",
                      ],
            )}
            style={hueStyle(hue)}
        >
            {outline && (
                <svg
                    aria-hidden
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                    className={cn(
                        "absolute inset-0 size-full [&_*]:[vector-effect:non-scaling-stroke]",
                        hue ? ["stroke-(--item-hue)", tintedFill] : "fill-panel stroke-fg-quaternary",
                    )}
                >
                    {outline}
                </svg>
            )}
            <InlineText
                id={plan_item_id}
                text={text}
                label="Text of the shape"
                addsSteps
                className={cn("relative w-full", textStyle(body))}
            />
        </div>
    )
}

export function TextItem({ item: { plan_item_id, body }, isSelected }: BoardItemProps) {
    const { hue, text = "" } = body
    return (
        <div
            className={cn(
                "flex min-w-0 flex-1 items-center rounded-xs px-2 py-1",
                hue ? "text-(--item-hue)" : "text-fg-primary",
                isSelected && "ring-2 ring-focus",
            )}
            style={hueStyle(hue)}
        >
            <InlineText
                id={plan_item_id}
                text={text}
                label="Text"
                placeholder="Write something"
                className={cn("w-full", textStyle({ align: "left", ...body }))}
            />
        </div>
    )
}

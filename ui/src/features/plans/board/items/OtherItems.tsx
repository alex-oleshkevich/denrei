import { cn } from "@denrei/kit/lib/utils"
import { Layers, Rocket, SearchX } from "lucide-react"
import { StatusIcon } from "@/features/issues"
import { FRAME_HEAD, inkPath } from "../geometry"
import { InlineText } from "./InlineText"
import { hueStyle } from "./item-style"
import type { BoardItemProps } from "./StickyNote"

const PEN_WIDTH = 4

const TARGET_LABELS = { issue: "Issue", epic: "Epic", release: "Release" } as const

export function InkItem({ item: { body, w, h }, isSelected }: BoardItemProps) {
    const { points = [], drawn = { w, h }, hue, pen_width = PEN_WIDTH } = body
    return (
        <svg
            aria-hidden
            viewBox={`0 0 ${drawn.w} ${drawn.h}`}
            preserveAspectRatio="none"
            className={cn(
                "size-full flex-1 overflow-visible fill-none",
                hue ? "stroke-(--item-hue)" : "stroke-fg-primary",
                isSelected && "rounded-xs ring-2 ring-focus",
            )}
            style={hueStyle(hue)}
        >
            <path d={inkPath(points)} strokeWidth={pen_width} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
    )
}

/** A real issue, epic or release. One that is deleted, or that the person may not open, comes without a target. */
export function LinkCard({ item: { body }, isSelected }: BoardItemProps) {
    const { target } = body
    const card = cn(
        "flex min-w-0 flex-1 flex-col gap-1.5 rounded-card border border-line-primary bg-card p-3 shadow-card",
        isSelected && "ring-2 ring-focus",
    )
    if (!target)
        return (
            <div className={card}>
                <span className="flex items-center gap-1.5 text-fg-tertiary text-ui">
                    <SearchX aria-hidden className="size-3.5 shrink-0" />
                    Not found
                </span>
            </div>
        )
    return (
        <div className={card}>
            <span className="flex items-center gap-1.5 text-fg-tertiary text-meta [&_svg]:size-3.5">
                {target.kind === "issue" && <StatusIcon status={target.status} />}
                {target.kind === "epic" && <Layers aria-hidden />}
                {target.kind === "release" && <Rocket aria-hidden />}
                {target.kind === "issue" ? target.key : `${TARGET_LABELS[target.kind]} · ${target.key}`}
            </span>
            <span className="wrap-anywhere line-clamp-3 font-medium text-fg-primary text-ui">{target.title}</span>
        </div>
    )
}

const FRAME_EDGES = ["inset-x-0 top-0 h-2", "inset-x-0 bottom-0 h-2", "inset-y-0 left-0 w-2", "inset-y-0 right-0 w-2"]

type FrameItemProps = BoardItemProps & {
    /** What a person drags would land in this frame. */
    isDropTarget: boolean
}

/** Only the head and the edges take the pointer, so what is inside stays reachable. */
export function FrameItem({ item: { plan_item_id, body }, isSelected, isDropTarget }: FrameItemProps) {
    const { hue, text = "" } = body
    return (
        <div
            className={cn(
                "relative min-w-0 flex-1 rounded-card border",
                hue
                    ? "border-(--item-hue) bg-[color-mix(in_oklab,var(--item-hue)_8%,var(--panel))]"
                    : "border-line-primary bg-band/60",
                (isSelected || isDropTarget) && "ring-2 ring-focus",
            )}
            style={hueStyle(hue)}
        >
            {FRAME_EDGES.map((edge) => (
                <span
                    key={edge}
                    aria-hidden
                    className={cn("frame-grip pointer-events-auto absolute cursor-grab", edge)}
                />
            ))}
            <div
                className="frame-grip pointer-events-auto relative flex cursor-grab items-center px-3"
                style={{ height: FRAME_HEAD }}
            >
                <InlineText
                    id={plan_item_id}
                    text={text}
                    label="Name of the frame"
                    emptyText="Frame"
                    className="w-full truncate font-medium text-fg-primary text-ui"
                />
            </div>
        </div>
    )
}

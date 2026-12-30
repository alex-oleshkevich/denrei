import { cn } from "@denrei/kit/lib/utils"
import {
    ArrowUpRight,
    Eraser,
    Frame,
    Hand,
    type LucideIcon,
    MousePointer2,
    Pencil,
    SquareCheck,
    StickyNote,
    Type,
} from "lucide-react"
import type { ReactNode } from "react"
import type { BoardShape, BoardTool } from "@/commands/plan-board-commands"

const shapeOutlines: Record<BoardShape, ReactNode> = {
    box: <rect x="2" y="3.5" width="12" height="9" rx="0.5" />,
    step: <rect x="2" y="3.5" width="12" height="9" rx="2.5" />,
    ellipse: <ellipse cx="8" cy="8" rx="6" ry="4.5" />,
    decision: <path d="M8 2 14 8 8 14 2 8Z" />,
    actor: <rect x="1.5" y="4.5" width="13" height="7" rx="3.5" />,
    triangle: <path d="M8 2.5 14 13H2Z" />,
    io: <path d="M5 3.5h9l-3 9H2Z" />,
    data: (
        <>
            <path d="M2.5 4.5a5.5 2 0 0 1 11 0v7a5.5 2 0 0 1-11 0Z" />
            <path d="M2.5 4.5a5.5 2 0 0 0 11 0" />
        </>
    ),
}

const icons: Record<Exclude<BoardTool, BoardShape>, LucideIcon> = {
    select: MousePointer2,
    hand: Hand,
    issue: SquareCheck,
    sticky: StickyNote,
    text: Type,
    arrow: ArrowUpRight,
    pen: Pencil,
    eraser: Eraser,
    frame: Frame,
}

export type ToolIconProps = { tool: BoardTool; className?: string }

export function ToolIcon({ tool, className }: ToolIconProps) {
    if (tool in shapeOutlines)
        return (
            <svg
                aria-hidden
                viewBox="0 0 16 16"
                className={cn("size-4 fill-none stroke-[1.4] stroke-current", className)}
                strokeLinejoin="round"
            >
                {shapeOutlines[tool as BoardShape]}
            </svg>
        )
    const Icon = icons[tool as keyof typeof icons]
    return <Icon aria-hidden className={className} />
}

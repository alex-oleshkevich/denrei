import { Button } from "@denrei/kit/components/ui/button"
import { useViewportStore } from "@xyflow/react"
import { Maximize, Minus, Plus, Redo2, Undo2 } from "lucide-react"
import type { ReactNode } from "react"

const PERCENT = 100

export type ControlButtonProps = {
    label: string
    isPressed?: boolean
    /** Without an action the button stays and keeps the focus. */
    onClick: (() => void) | undefined
    children: ReactNode
}

export function ControlButton({ label, isPressed, onClick, children }: ControlButtonProps) {
    return (
        <Button
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            title={label}
            aria-pressed={isPressed}
            aria-disabled={!onClick}
            onClick={onClick}
            className="aria-disabled:cursor-default aria-pressed:bg-selected aria-disabled:text-fg-quaternary aria-pressed:text-primary aria-disabled:hover:bg-transparent aria-disabled:hover:text-fg-quaternary"
        >
            {children}
        </Button>
    )
}

export type UndoButtonsProps = { undo: (() => void) | undefined; redo: (() => void) | undefined }

export function UndoButtons({ undo, redo }: UndoButtonsProps) {
    return (
        <>
            <ControlButton label="Undo" onClick={undo}>
                <Undo2 />
            </ControlButton>
            <ControlButton label="Redo" onClick={redo}>
                <Redo2 />
            </ControlButton>
        </>
    )
}

export type ZoomBarProps = {
    onZoomOut: () => void
    onZoomIn: () => void
    onReset: () => void
    onFit: () => void
}

/** The zoom of the React Flow canvas around it. */
export function ZoomBar({ onZoomOut, onZoomIn, onReset, onFit }: ZoomBarProps) {
    const percent = useViewportStore((store) => Math.round(store.transform[2] * PERCENT))
    // Two fingers zoom on a touch screen.
    const step = "text-fg-secondary pointer-coarse:hidden"

    return (
        <div
            role="toolbar"
            aria-label="Zoom"
            className="flex items-center rounded-xl border border-line-secondary bg-popover p-0.5 shadow-medium gap-controls-0"
        >
            <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Zoom out"
                title="Zoom out"
                onClick={onZoomOut}
                className={step}
            >
                <Minus />
            </Button>
            <Button
                variant="ghost"
                size="sm"
                aria-label={`Zoom to 100%, now ${percent}%`}
                title="Zoom to 100%"
                onClick={onReset}
                className="tabular w-12 px-0 text-fg-secondary text-ui"
            >
                {percent}%
            </Button>
            <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Zoom in"
                title="Zoom in"
                onClick={onZoomIn}
                className={step}
            >
                <Plus />
            </Button>
            <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Show the whole board"
                title="Show the whole board"
                onClick={onFit}
                className="text-fg-secondary"
            >
                <Maximize />
            </Button>
        </div>
    )
}

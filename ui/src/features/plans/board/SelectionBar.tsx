import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { Button } from "@denrei/kit/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@denrei/kit/components/ui/popover"
import { useNodesStore, useViewportStore } from "@xyflow/react"
import { ListTodo, MessageSquare, MoveRight, Palette, Shapes, Spline, Type } from "lucide-react"
import { type ComponentProps, type ReactNode, useLayoutEffect, useRef, useState } from "react"
import { commandActions } from "@/commands"
import { BOARD_ITEM_COMMAND_IDS } from "@/commands/plan-board-commands"
import type { boardContext } from "./board-context"
import type { BoardItem } from "./board-data"
import { type BoardPanel, useBoard, useBoardUi } from "./board-ui"
import { type BoardNode, boxOfNode, itemIdOf } from "./flow-nodes"
import { type Box, boundsOf } from "./geometry"
import { HueField } from "./HueField"
import { ArrowStyleField, ShapeField, TextStyleField } from "./StyleFields"

const GAP_PX = 12
const EDGE_PX = 8
/** The tools and the zoom buttons at the bottom of the board. */
const CONTROLS_PX = 64
/** The name over a screen, which stays as tall at every zoom. */
const SCREEN_NAME_PX = 32
const PICKED = '[aria-pressed="true"], [data-checked]'

/** Where the selection is on the screen. An arrow is as large as what it ties together. */
function useSelectionBox(selectedIds: readonly string[]): Box | undefined {
    const { rf } = useBoard()
    const nodes = useNodesStore((store) => store.nodes) as BoardNode[]
    const [x, y, zoom] = useViewportStore((store) => store.transform)
    const ids = new Set(
        selectedIds.flatMap((id) => {
            const edge = rf.getEdge(id)
            return edge ? [edge.source, edge.target] : [id]
        }),
    )
    const boxes = nodes.filter(({ id }) => ids.has(id) || ids.has(itemIdOf(id))).map(boxOfNode)
    if (boxes.length === 0) return undefined
    const area = boundsOf(boxes)
    return { x: area.x * zoom + x, y: area.y * zoom + y, w: area.w * zoom, h: area.h * zoom }
}

type BoardCommands = ReturnType<typeof boardContext>

export type SelectionBarProps = { context: BoardCommands; items: readonly BoardItem[] }

/** The most used actions beside the selection. The menu at its end has all of them. */
export function SelectionBar({ context, items }: SelectionBarProps) {
    const isHidden = useBoardUi((ui) => ui.isDragging || ui.editingId !== undefined || ui.tool !== "select")
    const selectedIds = useBoardUi((ui) => ui.selectedIds)
    if (isHidden || selectedIds.length === 0 || !context.planBoard.selection) return null
    const selected = items.filter(({ plan_item_id }) => selectedIds.includes(plan_item_id))
    return <FloatingBar context={context} selected={selected} selectedIds={selectedIds} />
}

type FloatingBarProps = { context: BoardCommands; selected: readonly BoardItem[]; selectedIds: readonly string[] }

function FloatingBar({ context, selected, selectedIds }: FloatingBarProps) {
    const { actions, workspace, roomInView } = useBoard()
    useBoardUi((ui) => ui.isPanelOpen)
    const box = useSelectionBox(selectedIds)
    const bar = useRef<HTMLDivElement>(null)
    const [size, setSize] = useState({ w: 0, h: 0 })
    useLayoutEffect(() => {
        const { offsetWidth: w = 0, offsetHeight: h = 0 } = bar.current ?? {}
        setSize((old) => (old.w === w && old.h === h ? old : { w, h }))
    })
    const { selection } = context.planBoard
    if (!box || !selection) return null

    const room = roomInView()
    if (box.x > room.w || box.y > room.h || box.x + box.w < 0 || box.y + box.h < 0) return null
    const hasScreen = selected.some(({ kind }) => kind === "screen")
    const above = box.y - size.h - GAP_PX - (hasScreen ? SCREEN_NAME_PX : 0)
    const below = box.y + box.h + GAP_PX
    const top = above >= EDGE_PX ? above : below
    const clamp = (value: number, max: number) => Math.max(EDGE_PX, Math.min(value, max - EDGE_PX))
    const body = selected[0]?.body ?? {}

    return (
        <div
            ref={bar}
            role="toolbar"
            aria-label="Selection"
            className="absolute z-6 flex items-center gap-controls-0.5 rounded-xl border border-line-secondary bg-popover p-1 shadow-medium"
            style={{
                left: clamp(box.x + box.w / 2 - size.w / 2, room.w - size.w),
                top: clamp(top, room.h - size.h - CONTROLS_PX),
            }}
        >
            {selection.changeColor && (
                <BarPanel panel="color" label="Change color" icon={<Palette />}>
                    <HueField
                        value={body.hue}
                        isOptional={selected.every(({ kind }) => kind !== "sticky")}
                        onChange={actions.setHue}
                    />
                </BarPanel>
            )}
            {selection.changeShape && (
                <BarPanel panel="shape" label="Change shape" icon={<Shapes />}>
                    <ShapeField value={body.shape} onChange={(shape) => actions.setBody({ shape })} />
                </BarPanel>
            )}
            {selection.changeText && (
                <BarPanel panel="text" label="Change text style" icon={<Type />}>
                    <TextStyleField value={body} onChange={actions.setBody} />
                </BarPanel>
            )}
            {selection.changeArrow && (
                <BarPanel panel="arrow" label="Change arrow style" icon={<Spline />}>
                    <ArrowStyleField value={body} onChange={actions.setBody} />
                </BarPanel>
            )}
            {selection.connect && (
                <BarButton label="Connect with an arrow" onClick={selection.connect}>
                    <MoveRight />
                </BarButton>
            )}
            {selection.convert && (
                <BarButton label="Convert to issues" onClick={selection.convert}>
                    <ListTodo />
                </BarButton>
            )}
            {selection.ask && (
                <BarButton label="Ask about this" onClick={selection.ask}>
                    <MessageSquare />
                </BarButton>
            )}
            <RowMenu
                label="More actions"
                className="size-8"
                getActions={() => commandActions(BOARD_ITEM_COMMAND_IDS, { workspace, ...context })}
            />
        </div>
    )
}

type BarButtonProps = ComponentProps<typeof Button> & { label: string }

function BarButton({ label, ...props }: BarButtonProps) {
    return (
        <Button variant="ghost" size="icon" aria-label={label} title={label} className="text-fg-secondary" {...props} />
    )
}

type BarPanelProps = { panel: BoardPanel; label: string; icon: ReactNode; children: ReactNode }

/** Open state lives with the board, so a command can open it too. */
function BarPanel({ panel, label, icon, children }: BarPanelProps) {
    const { ui } = useBoard()
    const isOpen = useBoardUi((state) => state.panel === panel)
    const fields = useRef<HTMLDivElement>(null)
    return (
        <Popover open={isOpen} onOpenChange={(open) => ui.set({ panel: open ? panel : undefined })}>
            <PopoverTrigger render={<BarButton label={label} />}>{icon}</PopoverTrigger>
            <PopoverContent
                side="top"
                sideOffset={8}
                aria-label={label}
                className="w-auto max-w-78 p-3"
                initialFocus={() => fields.current?.querySelector<HTMLElement>(PICKED) ?? true}
            >
                <div ref={fields}>{children}</div>
            </PopoverContent>
        </Popover>
    )
}

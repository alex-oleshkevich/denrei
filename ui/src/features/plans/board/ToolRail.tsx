import { Button } from "@denrei/kit/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@denrei/kit/components/ui/popover"
import { Tooltip, TooltipContent, TooltipTrigger } from "@denrei/kit/components/ui/tooltip"
import { cn } from "@denrei/kit/lib/utils"
import type { Hotkey } from "@tanstack/react-hotkeys"
import { AppWindow, CopyPlus, Image, PencilRuler, SquareArrowOutUpRight, X } from "lucide-react"
import { memo, type ReactNode, useState } from "react"
import { HotkeyHint } from "@/commands/HotkeyHint"
import {
    type BoardShape,
    type BoardTool,
    boardToolHotkeys,
    boardToolTitles,
    type PlanBoardContext,
} from "@/commands/plan-board-commands"
import { isShape, SHAPES } from "./board-edits"
import { useBoard, useBoardUi } from "./board-ui"
import { HueField } from "./HueField"
import { ToolIcon } from "./tool-icons"

const PEN_WIDTHS = [
    { width: 2, label: "Thin" },
    { width: 4, label: "Medium" },
    { width: 8, label: "Thick" },
]

const BEFORE_SHAPES: readonly BoardTool[] = ["select", "hand", "issue", "sticky"]
const AFTER_SHAPES: readonly BoardTool[] = ["text", "arrow", "pen", "eraser", "frame"]

const floating = "rounded-xl border border-line-secondary bg-popover shadow-medium"

export type ToolRailProps = Pick<
    PlanBoardContext,
    "tool" | "pickTool" | "addImage" | "addCard" | "addScreen" | "addMockup"
>

type RailButtonProps = {
    label: string
    hotkey?: Hotkey
    isOn?: boolean
    onClick: () => void
    children: ReactNode
}

function RailButton({ label, hotkey, isOn, onClick, children }: RailButtonProps) {
    return (
        <Tooltip>
            <TooltipTrigger
                render={
                    <Button
                        variant="ghost"
                        size="icon"
                        aria-label={label}
                        aria-pressed={isOn}
                        onClick={onClick}
                        className="text-fg-secondary aria-pressed:bg-brand/15 aria-pressed:text-fg-primary"
                    />
                }
            >
                {children}
            </TooltipTrigger>
            <TooltipContent side="right">
                {label}
                {hotkey && <HotkeyHint hotkey={hotkey} />}
            </TooltipContent>
        </Tooltip>
    )
}

/** The tools beside a wide board. A narrow one has them behind one button. */
export const ToolRail = memo(function ToolRail(props: ToolRailProps) {
    const { tool, pickTool, addImage, addCard, addScreen, addMockup } = props
    const toolButton = (own: BoardTool) => (
        <RailButton
            key={own}
            label={boardToolTitles[own]}
            hotkey={boardToolHotkeys[own]}
            isOn={tool === own}
            onClick={() => pickTool(own)}
        >
            <ToolIcon tool={own} />
        </RailButton>
    )
    return (
        <>
            <div
                role="toolbar"
                aria-label="Tools"
                aria-orientation="vertical"
                className={cn(
                    floating,
                    "@max-xl/board:hidden absolute top-3 left-3 z-5 flex max-h-[calc(100%-1.5rem)] flex-col gap-controls-0.5 overflow-y-auto p-1",
                )}
            >
                {BEFORE_SHAPES.map(toolButton)}
                <ShapesButton tool={tool} pickTool={pickTool} />
                {AFTER_SHAPES.map(toolButton)}
                <RailButton label="Screen…" hotkey="Shift+S" onClick={addScreen}>
                    <AppWindow />
                </RailButton>
                <RailButton label="Add an existing mockup…" onClick={addMockup}>
                    <CopyPlus />
                </RailButton>
                <RailButton label="Image…" hotkey="I" onClick={addImage}>
                    <Image />
                </RailButton>
                <RailButton label="Existing issue, epic or release…" hotkey="#" onClick={addCard}>
                    <SquareArrowOutUpRight />
                </RailButton>
            </div>
            <NarrowTools {...props} />
            {tool === "pen" && <PenOptions />}
        </>
    )
})

type ShapesButtonProps = Pick<ToolRailProps, "tool" | "pickTool">

function ShapesButton({ tool, pickTool }: ShapesButtonProps) {
    const [isOpen, setOpen] = useState(false)
    const picked: BoardShape = isShape(tool) ? tool : "step"
    return (
        <Popover open={isOpen} onOpenChange={setOpen}>
            <PopoverTrigger
                render={
                    <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Shapes"
                        title="Shapes"
                        aria-pressed={isShape(tool)}
                        className="text-fg-secondary aria-pressed:bg-brand/15 aria-pressed:text-fg-primary"
                    />
                }
            >
                <ToolIcon tool={picked} />
            </PopoverTrigger>
            <PopoverContent side="right" align="start" aria-label="Shapes" className="w-72 p-1.5">
                <ToolGrid
                    tools={SHAPES}
                    tool={tool}
                    onPick={(shape) => {
                        setOpen(false)
                        pickTool(shape)
                    }}
                />
            </PopoverContent>
        </Popover>
    )
}

type ToolGridProps = { tools: readonly BoardTool[]; tool: BoardTool; onPick: (tool: BoardTool) => void }

function ToolGrid({ tools, tool, onPick }: ToolGridProps) {
    return (
        <div className="grid grid-cols-2 gap-0.5">
            {tools.map((own) => (
                <Button
                    key={own}
                    variant="ghost"
                    aria-pressed={own === tool}
                    onClick={() => onPick(own)}
                    className="justify-start gap-2 px-2 font-normal text-fg-secondary text-ui aria-pressed:bg-brand/15 aria-pressed:text-fg-primary max-md:h-item"
                >
                    <ToolIcon tool={own} />
                    <span className="truncate">{boardToolTitles[own]}</span>
                </Button>
            ))}
        </div>
    )
}

const NARROW_TOOLS: readonly BoardTool[] = [...BEFORE_SHAPES, ...SHAPES, ...AFTER_SHAPES]

function NarrowTools({ tool, pickTool, addImage, addCard, addScreen, addMockup }: ToolRailProps) {
    const [isOpen, setOpen] = useState(false)
    const close =
        <Value,>(act: (value: Value) => void) =>
        (value: Value) => {
            setOpen(false)
            act(value)
        }
    const isPicked = tool !== "select"
    return (
        <div
            className={cn(
                floating,
                "@xl/board:hidden absolute bottom-3 left-3 z-5 flex items-center gap-controls-0 p-1",
            )}
        >
            <Popover open={isOpen} onOpenChange={setOpen}>
                <PopoverTrigger render={<Button variant="ghost" />}>
                    {isPicked ? <ToolIcon tool={tool} /> : <PencilRuler />}
                    {isPicked ? boardToolTitles[tool] : "Tools"}
                </PopoverTrigger>
                <PopoverContent
                    side="top"
                    align="start"
                    aria-label="Tools"
                    className="max-h-(--available-height) w-80 max-w-[calc(100vw-1.5rem)] gap-0.5 overflow-y-auto p-1.5"
                >
                    <ToolGrid tools={NARROW_TOOLS} tool={tool} onPick={close(pickTool)} />
                    {[
                        { label: "Screen…", icon: AppWindow, add: addScreen },
                        { label: "Add an existing mockup…", icon: CopyPlus, add: addMockup },
                        { label: "Image…", icon: Image, add: addImage },
                        { label: "Existing issue, epic or release…", icon: SquareArrowOutUpRight, add: addCard },
                    ].map(({ label, icon: Icon, add }) => (
                        <Button
                            key={label}
                            variant="ghost"
                            onClick={close(add)}
                            className="justify-start gap-2 px-2 font-normal text-fg-secondary text-ui max-md:h-item"
                        >
                            <Icon /> {label}
                        </Button>
                    ))}
                </PopoverContent>
            </Popover>
            {isPicked && (
                <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Leave the tool"
                    title="Leave the tool"
                    onClick={() => pickTool("select")}
                >
                    <X />
                </Button>
            )}
        </div>
    )
}

function PenOptions() {
    const { ui } = useBoard()
    const penWidth = useBoardUi((state) => state.penWidth)
    const hue = useBoardUi((state) => state.lastHues.ink)
    return (
        <fieldset
            aria-label="Pen"
            className={cn(
                floating,
                "absolute top-3 left-16 z-5 flex w-74 max-w-[calc(100%-1.5rem)] flex-col gap-2.5 p-3 @max-xl/board:left-3",
            )}
        >
            <div className="flex gap-controls-1">
                {PEN_WIDTHS.map(({ width, label }) => (
                    <Button
                        key={width}
                        variant="toggle"
                        size="sm"
                        aria-pressed={width === penWidth}
                        onClick={() => ui.set({ penWidth: width })}
                    >
                        <span aria-hidden className="w-4 rounded-full bg-current" style={{ height: width }} />
                        {label}
                    </Button>
                ))}
            </div>
            <HueField value={hue} isOptional onChange={(ink) => ui.set({ lastHues: { ...ui.get().lastHues, ink } })} />
        </fieldset>
    )
}

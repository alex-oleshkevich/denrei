import { Button } from "@denrei/kit/components/ui/button"
import { cn } from "@denrei/kit/lib/utils"
import type { ThemeMode } from "@denrei/kit/theme"
import { type NodeProps, useViewportStore } from "@xyflow/react"
import { Lock, X } from "lucide-react"
import { createContext, memo, type TouchEvent, use, useMemo } from "react"
import type { Mockup } from "../design/design-types"
import { EditableScreen, frameIdOf } from "../design/editor/EditableScreen"
import { useEditorState } from "../design/editor/editor-state"
import { zoomOf } from "../design/editor/FrameOverlay"
import { CommentPins } from "../design/mockups/CommentPins"
import { ApprovalMark } from "../design/mockups/mockup-parts"
import { Anchor } from "./Anchor"
import { sizeOfScreen } from "./board-items"
import { useBoard } from "./board-ui"
import { SCREEN_GRIP, type ScreenNodeType, TWIN_GAP } from "./flow-nodes"

/** Below this zoom the names get smaller with the screens, so they do not cover what is above them. */
const MIN_NAME_ZOOM = 0.4
/** Below this zoom the pins get smaller too, so they do not cover the parts. */
const MIN_PIN_ZOOM = 0.5

/** How all screens are drawn. It stays the same while one of them changes. */
export const ScreenLookContext = createContext<{ theme: ThemeMode; components: readonly Mockup[] }>({
    theme: "light",
    components: [],
})

/** A drag changes only the place, so nothing in the screen is drawn again. */
const isSameScreen = (a: NodeProps<ScreenNodeType>, b: NodeProps<ScreenNodeType>) =>
    a.data === b.data && a.selected === b.selected

/** React Flow never pans from an item that can be dragged. A screen is dragged by its name, so a finger on it pans. */
function panFromScreen(event: TouchEvent) {
    const { target } = event
    if (!(target instanceof Element) || !target.closest(".nopan")?.matches(".react-flow__node")) return
    // The menu would take a pan for a long press: it does not see the finger move.
    event.stopPropagation()
    const { touches, targetTouches, changedTouches } = event.nativeEvent
    target.closest(".react-flow__renderer")?.dispatchEvent(
        new window.TouchEvent("touchstart", {
            cancelable: true,
            touches: [...touches],
            targetTouches: [...targetTouches],
            changedTouches: [...changedTouches],
        }),
    )
}

export const ScreenNodeView = memo(function ScreenNodeView({ id, data, selected }: NodeProps<ScreenNodeType>) {
    const { mockup, widths, item } = data
    const { theme, components } = use(ScreenLookContext)
    const { screens } = useBoard()
    const pins = useMemo(() => mockup.kind === "screen" && <ScreenPins mockup={mockup} />, [mockup])
    const isWhole = useEditorState((state) => state.selected?.mockup_id !== mockup.mockup_id || !state.selected.part_id)

    return (
        <div className="flex items-start" style={{ gap: TWIN_GAP }} onTouchStart={panFromScreen}>
            <ScreenHead id={id} mockup={mockup} isLocked={item.body.is_locked === true} />
            {selected && isWhole && (
                <span aria-hidden className="pointer-events-none absolute inset-0 rounded-lg ring-2 ring-focus" />
            )}
            {widths.map((width, index) => (
                <EditableScreen
                    key={frameIdOf(mockup.mockup_id, width)}
                    mockup={mockup}
                    components={components}
                    width={width}
                    minHeight={mockup.kind === "screen" ? sizeOfScreen(mockup).h : 0}
                    theme={theme}
                    canPick={screens.canPick}
                    onPick={screens.showOptions}
                >
                    {index === 0 && pins}
                </EditableScreen>
            ))}
            <Anchor />
        </div>
    )
}, isSameScreen)

type ScreenPinsProps = { mockup: Mockup }

function ScreenPins({ mockup }: ScreenPinsProps) {
    const { editor, commentActions } = useBoard()
    const zoom = useViewportStore((state) => Math.max(zoomOf(state), MIN_PIN_ZOOM))
    const isPlacing = useEditorState(({ placing_id }) => placing_id === mockup.mockup_id)
    // A resolved comment would only cover the parts. The page of the mockup shows it.
    const withOpenComments = useMemo(
        () => ({ ...mockup, comments: mockup.comments.filter(({ is_resolved }) => !is_resolved) }),
        [mockup],
    )

    return (
        <CommentPins
            mockup={withOpenComments}
            actions={commentActions}
            zoom={zoom}
            isPlacing={isPlacing}
            onPlacingEnd={() => editor.set({ placing_id: null })}
        />
    )
}

type ScreenHeadProps = { id: string; mockup: Mockup; isLocked: boolean }

/** A press here is about the whole screen. */
function ScreenHead({ id, mockup, isLocked }: ScreenHeadProps) {
    const { editor, screens } = useBoard()
    const zoom = useViewportStore((state) => Math.max(zoomOf(state), MIN_NAME_ZOOM))

    return (
        // biome-ignore lint/a11y/noStaticElementInteractions: Escape selects the whole screen too
        // biome-ignore lint/a11y/useKeyWithClickEvents: Escape selects the whole screen too
        <div
            onClick={editor.clearPart}
            onContextMenu={editor.clearPart}
            className={cn(
                SCREEN_GRIP,
                "nopan @container/head absolute bottom-full left-0 flex h-8 origin-bottom-left cursor-grab items-center gap-1.5 px-1 text-fg-secondary text-ui hover:text-fg-primary active:cursor-grabbing",
            )}
            style={{ width: `${zoom * 100}%`, transform: `scale(${1 / zoom})` }}
        >
            <span className="@max-[4rem]/head:truncate shrink-0 text-meta opacity-80">{mockup.key ?? "Component"}</span>
            <span className="truncate font-medium">{mockup.name}</span>
            {isLocked && <Lock aria-label="Locked" className="size-3 shrink-0 text-fg-tertiary" />}
            {/* A screen that is far away has room for the icon only. */}
            <span className="flex @max-[7rem]/head:hidden shrink-0 @max-[15rem]/head:[&>span]:text-[0px]">
                <ApprovalMark mockup={mockup} />
            </span>
            {mockup.kind === "component" && (
                <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Close ${mockup.name}`}
                    title="Close component"
                    onClick={(event) => {
                        event.stopPropagation()
                        screens.closeComponent(id)
                    }}
                    className="nodrag ml-auto shrink-0"
                >
                    <X />
                </Button>
            )}
        </div>
    )
}

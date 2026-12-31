import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { cn } from "@denrei/kit/lib/utils"
import type { ThemeMode } from "@denrei/kit/theme"
import { useEffect } from "react"
import { DEVICE_SIZE, type Device, type Mockup } from "../../design/design-types"
import { ScreenFrame } from "../../design/mockups/ScreenFrame"
import { useElementSize } from "../../design/mockups/use-element-size"
import { useSpots } from "./use-spots"

export type PlayStageProps = {
    screen: Mockup
    screens: readonly Mockup[]
    components: readonly Mockup[]
    device: Device
    theme: ThemeMode
    /** Shows which parts can be clicked. */
    isHinting: boolean
    onOpen: (mockup_id: string) => void
    /** A click where nothing opens. */
    onMiss: () => void
}

/** The screen that is open, as large as it is on its device. It gets smaller only when there is no room. */
export function PlayStage({ screen, screens, components, device, theme, isHinting, onOpen, onMiss }: PlayStageProps) {
    const { mockup_id, name, content } = screen
    const isPhone = useIsMobile()
    const [stage, roomWidth, roomHeight] = useElementSize()
    const [layer, spots] = useSpots(screen, screens)
    const { width, height } = DEVICE_SIZE[device]
    // A phone scrolls a tall screen, so the text on it keeps its size.
    const scale = Math.min(1, (roomWidth ?? width) / width, isPhone ? 1 : (roomHeight ?? height) / height)

    // biome-ignore lint/correctness/useExhaustiveDependencies: the part that had the focus goes with its screen
    useEffect(() => {
        stage.current?.focus()
        stage.current?.scrollTo(0, 0)
    }, [mockup_id])

    return (
        // biome-ignore lint/a11y/noStaticElementInteractions: Tab reaches every part that can be clicked
        // biome-ignore lint/a11y/useKeyWithClickEvents: Tab reaches every part that can be clicked
        <div
            ref={stage}
            tabIndex={-1}
            onClick={({ target }) => target instanceof Element && !target.closest("button") && onMiss()}
            className="flex min-h-0 flex-1 overflow-auto outline-none"
        >
            <div className="m-auto">
                <ScreenFrame
                    content={content}
                    components={components}
                    device={device}
                    title={name}
                    scale={scale}
                    theme={theme}
                    isWhole
                >
                    <div ref={layer} className="absolute inset-0">
                        {spots.map(({ to_id, label, box: { x, y, ...size } }, index) => (
                            <button
                                // biome-ignore lint/suspicious/noArrayIndexKey: one component can be on a screen twice
                                key={index}
                                type="button"
                                aria-label={label}
                                onClick={() => onOpen(to_id)}
                                className={cn(
                                    "press-row absolute cursor-pointer rounded-md outline-none focus-visible:ring-2 focus-visible:ring-focus",
                                    isHinting && "bg-brand/15 ring-2 ring-brand",
                                )}
                                style={{ left: x, top: y, ...size }}
                            />
                        ))}
                    </div>
                </ScreenFrame>
            </div>
        </div>
    )
}

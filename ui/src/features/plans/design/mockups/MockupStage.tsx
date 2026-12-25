import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import type { MockupZoom } from "@/commands/plan-mockup-commands"
import { DEVICE_SIZE } from "../design-types"
import { CommentPins, type CommentPinsProps } from "./CommentPins"
import type { MockupView } from "./mockup-cache"
import { ScreenFrame } from "./ScreenFrame"
import { useElementSize } from "./use-element-size"

const PADDING_PX = 32
const PHONE_PADDING_PX = 16

export type MockupStageProps = Omit<CommentPinsProps, "mockup" | "zoom"> & { mockup: MockupView; zoom: MockupZoom }

/** One screen, large, with its comments on top. */
export function MockupStage({ mockup, zoom, ...pins }: MockupStageProps) {
    const [ref, stageWidth] = useElementSize()
    const [view, , viewHeight] = useElementSize()
    const padding = useIsMobile() ? PHONE_PADDING_PX : PADDING_PX
    const { content, components, device, name } = mockup
    const { width, height } = DEVICE_SIZE[device]
    const room = (length: number | undefined, needed: number) => (length ? (length - 2 * padding) / needed : 1)
    const scale = zoom === "fit" ? Math.min(1, room(stageWidth, width), room(viewHeight, height)) : Number(zoom) / 100

    return (
        <div ref={ref} className="relative min-h-0 flex-1 overflow-auto">
            {/* Above the details the page scrolls, so there a screen fits by its width alone. */}
            <div ref={view} aria-hidden className="pointer-events-none absolute inset-0 hidden @5xl/panel:block" />
            <div className="flex w-max min-w-full justify-center" style={{ padding }}>
                <ScreenFrame
                    content={content}
                    components={components}
                    device={device}
                    title={name}
                    scale={scale}
                    isWhole
                >
                    <CommentPins mockup={mockup} zoom={scale} {...pins} />
                </ScreenFrame>
            </div>
        </div>
    )
}

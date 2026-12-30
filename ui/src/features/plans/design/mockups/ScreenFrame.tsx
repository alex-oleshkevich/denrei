import { cn } from "@denrei/kit/lib/utils"
import { type ThemeMode, useTheme } from "@denrei/kit/theme"
import { type ReactNode, useLayoutEffect, useRef, useState } from "react"
import { DEVICE_SIZE, type Device, type Mockup, type ScreenContent } from "../design-types"
import { ScreenView } from "../ScreenView"

export type ScreenFrameProps = {
    content: ScreenContent
    components: readonly Mockup[]
    device: Device
    title: string
    scale: number
    /** The theme of the app when it is left out. */
    theme?: ThemeMode
    /** Grows with a screen that is longer than the device, where a small picture only shows the top. */
    isWhole?: boolean
    /** Drawn over the screen at full size, such as comment pins. */
    children?: ReactNode
}

/** A screen in a device frame, made smaller or larger without a new layout of what is in it. */
export function ScreenFrame({
    content,
    components,
    device,
    title,
    scale,
    theme,
    isWhole = false,
    children,
}: ScreenFrameProps) {
    const { resolvedTheme } = useTheme()
    const { width, height: deviceHeight } = DEVICE_SIZE[device]
    const frame = useRef<HTMLDivElement>(null)
    const [wholeHeight, setWholeHeight] = useState(deviceHeight)
    const height = isWhole ? wholeHeight : deviceHeight

    useLayoutEffect(() => {
        const element = frame.current
        if (!element || !isWhole) return
        const observer = new ResizeObserver(() => setWholeHeight(element.offsetHeight))
        observer.observe(element)
        return () => observer.disconnect()
    }, [isWhole])

    return (
        <div className="relative shrink-0" style={{ width: width * scale, height: height * scale }}>
            <div
                ref={frame}
                className={cn(
                    "absolute top-0 left-0 origin-top-left ring-1 ring-line-primary",
                    device === "phone" ? "rounded-2xl" : "rounded-lg",
                )}
                style={{ width, height: isWhole ? undefined : height, transform: `scale(${scale})` }}
            >
                <div className="size-full overflow-hidden rounded-[inherit] bg-panel">
                    <ScreenView
                        content={content}
                        components={components}
                        title={title}
                        width={width}
                        minHeight={deviceHeight}
                        theme={theme ?? resolvedTheme}
                    />
                </div>
                {children}
            </div>
        </div>
    )
}

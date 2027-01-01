import { Button } from "@denrei/kit/components/ui/button"
import { Dialog, DialogContent, DialogTitle } from "@denrei/kit/components/ui/dialog"
import type { ThemeMode } from "@denrei/kit/theme"
import { ArrowLeft, ArrowRight, Monitor, Moon, RotateCcw, Smartphone, Sun, X } from "lucide-react"
import { useRef, useState } from "react"
import { usePageCommandContext } from "@/commands"
import { ControlButton } from "../../CanvasControls"
import type { Device, Mockup } from "../../design/design-types"
import { usesComponent } from "../../design/own-components"
import { PlayStage } from "./PlayStage"
import type { PlayLink } from "./play-links"

export type ScreenPlayProps = {
    /** The screens on the board, the first one first. */
    screens: readonly Mockup[]
    components: readonly Mockup[]
    startId: string
    linksFrom: (mockup_id: string) => readonly PlayLink[]
    theme: ThemeMode
    onThemeToggle: () => void
    /** Gets the screen that was open. */
    onClose: (mockup_id: string) => void
}

/** The screens over the whole window, one at a time, as if they were the app. */
export function ScreenPlay(props: ScreenPlayProps) {
    const { screens, startId } = props
    const [opened, setTrail] = useState<readonly string[]>([startId])
    // Someone can delete a screen meanwhile.
    const trail = opened.filter((id) => screens.some(({ mockup_id }) => mockup_id === id))
    const first = screens[0]
    const screen = screens.find(({ mockup_id }) => mockup_id === trail.at(-1)) ?? first
    if (!screen || !first) return null
    return (
        <PlayedScreen
            {...props}
            screen={screen}
            onOpen={(mockup_id) => setTrail([...trail, mockup_id])}
            onBack={trail.length > 1 ? () => setTrail(trail.slice(0, -1)) : undefined}
            onRestart={() => setTrail([first.mockup_id])}
        />
    )
}

type PlayedScreenProps = ScreenPlayProps & {
    screen: Mockup
    onOpen: (mockup_id: string) => void
    onBack: (() => void) | undefined
    onRestart: () => void
}

function PlayedScreen({
    screen,
    screens,
    components,
    linksFrom,
    theme,
    onThemeToggle,
    onOpen,
    onBack,
    onRestart,
    onClose,
}: PlayedScreenProps) {
    const { mockup_id, name } = screen
    const opensScreen = ({ content }: Mockup) =>
        Object.values(content.parts ?? {}).some(({ opens_id }) => screens.some((other) => other.mockup_id === opens_id))
    const hasSpots =
        opensScreen(screen) ||
        components.some(
            (component) =>
                opensScreen(component) && usesComponent(screen.content.parts ?? {}, component.mockup_id, components),
        )
    const [chosenDevice, setChosenDevice] = useState<Device>()
    /** The screen on which a person asked where to go. */
    const [hintedId, setHintedId] = useState<string>()
    const choices = useRef<HTMLDivElement>(null)

    const device = chosenDevice ?? screen.device
    const links = linksFrom(mockup_id).filter(({ to_id }) => screens.some((other) => other.mockup_id === to_id))
    const isHinting = hintedId === mockup_id

    const next = () => {
        const [link] = links
        if (link && links.length === 1) return onOpen(link.to_id)
        setHintedId(mockup_id)
        requestAnimationFrame(() => {
            const buttons = [...(choices.current?.querySelectorAll("button") ?? [])]
            const index = buttons.findIndex((button) => button.matches(":focus"))
            buttons[(index + 1) % buttons.length]?.focus()
        })
    }
    const toggleWidth = () => {
        const other = device === "phone" ? "desktop" : "phone"
        setChosenDevice(other === screen.device ? undefined : other)
    }
    const close = () => onClose(mockup_id)

    usePageCommandContext({
        planPlay: { back: onBack, next, restart: onRestart, toggleTheme: onThemeToggle, toggleWidth, close },
    })

    return (
        <Dialog open disablePointerDismissal onOpenChange={close}>
            <DialogContent
                showCloseButton={false}
                initialFocus={false}
                // The dialog would stop the arrow keys before the commands get them.
                onKeyDown={(event) => event.preventBaseUIHandler()}
                className="top-0 left-0 flex h-dvh w-dvw max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none bg-frame p-0 ring-0 sm:max-w-none"
            >
                <DialogTitle className="sr-only">{name}</DialogTitle>
                <div
                    role="toolbar"
                    aria-label="Play"
                    data-keys-pass
                    className="flex h-header shrink-0 items-center gap-controls-1 px-2"
                >
                    <ControlButton label="Back" onClick={onBack}>
                        <ArrowLeft />
                    </ControlButton>
                    <ControlButton label="Restart" onClick={onRestart}>
                        <RotateCcw />
                    </ControlButton>
                    <span className="flex-1" />
                    <ControlButton
                        label={theme === "dark" ? "Show screens in light" : "Show screens in dark"}
                        onClick={onThemeToggle}
                    >
                        {theme === "dark" ? <Sun /> : <Moon />}
                    </ControlButton>
                    <ControlButton
                        label={device === "phone" ? "Show at desktop width" : "Show at phone width"}
                        onClick={toggleWidth}
                    >
                        {device === "phone" ? <Monitor /> : <Smartphone />}
                    </ControlButton>
                    <ControlButton label="Close" onClick={close}>
                        <X />
                    </ControlButton>
                </div>
                <PlayStage
                    screen={screen}
                    screens={screens}
                    components={components}
                    device={device}
                    theme={theme}
                    isHinting={isHinting}
                    onOpen={onOpen}
                    onMiss={() => setHintedId(isHinting ? undefined : mockup_id)}
                />
                {isHinting && (links.length > 0 || !hasSpots) && (
                    <div
                        ref={choices}
                        className="absolute inset-x-0 bottom-4 mx-auto flex w-fit max-w-[calc(100%-2rem)] flex-wrap justify-center gap-controls-1 rounded-xl border border-line-secondary bg-popover p-1 shadow-medium"
                    >
                        {links.map(({ arrow_id, to_id, text }) => (
                            <Button key={arrow_id} variant="ghost" onClick={() => onOpen(to_id)} className="min-w-0">
                                <span className="truncate">
                                    {text || screens.find((other) => other.mockup_id === to_id)?.name}
                                </span>
                                <ArrowRight />
                            </Button>
                        ))}
                        {links.length === 0 && (
                            <p role="status" className="px-3 py-1.5 text-fg-secondary text-ui">
                                Nothing here opens another screen.
                            </p>
                        )}
                    </div>
                )}
            </DialogContent>
        </Dialog>
    )
}

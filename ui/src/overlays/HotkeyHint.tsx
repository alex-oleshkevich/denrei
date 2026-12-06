import { Kbd, KbdGroup } from "@denrei/kit/components/ui/kbd"
import { formatForDisplay, type HotkeyChord, type HotkeySequence } from "@tanstack/react-hotkeys"
import { Fragment } from "react"

export type HotkeyHintProps = { hotkey: string | readonly string[] }

export function HotkeyHint({ hotkey }: HotkeyHintProps) {
    const steps =
        typeof hotkey === "string"
            ? [formatForDisplay(hotkey as HotkeyChord, { parts: true })]
            : formatForDisplay(hotkey as HotkeySequence, { parts: true })

    return (
        <span className="flex items-center gap-1">
            {steps.map((parts, index) => (
                <Fragment key={parts.join("+")}>
                    {index > 0 && <span>then</span>}
                    <KbdGroup>
                        {parts.map((part) => (
                            <Kbd key={part}>{part}</Kbd>
                        ))}
                    </KbdGroup>
                </Fragment>
            ))}
        </span>
    )
}

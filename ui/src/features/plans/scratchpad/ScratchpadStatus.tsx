import { Button } from "@denrei/kit/components/ui/button"
import { Check, Loader2, TriangleAlert } from "lucide-react"
import { useRef } from "react"
import type { SaveState } from "./scratchpad-data"

export type ScratchpadStatusProps = { state: SaveState; isTooLong: boolean; onRetry: () => void }

export function ScratchpadStatus({ state, isTooLong, onRetry }: ScratchpadStatusProps) {
    const status = useRef<HTMLSpanElement>(null)

    return (
        <>
            <span
                ref={status}
                role="status"
                tabIndex={-1}
                className="flex items-center gap-1.5 whitespace-nowrap text-fg-tertiary text-meta outline-none [&_svg]:size-3.5"
            >
                {state === "saved" && (
                    <>
                        <Check aria-hidden /> Saved
                    </>
                )}
                {state === "saving" && (
                    <>
                        <Loader2 aria-hidden className="animate-spin" /> Saving…
                    </>
                )}
                {state === "failed" && (
                    <span className="flex items-center gap-1.5 text-error">
                        <TriangleAlert aria-hidden /> {isTooLong ? "Too long to save" : "Not saved"}
                    </span>
                )}
            </span>
            {state === "failed" && !isTooLong && (
                <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                        status.current?.focus()
                        onRetry()
                    }}
                >
                    Retry
                </Button>
            )}
        </>
    )
}

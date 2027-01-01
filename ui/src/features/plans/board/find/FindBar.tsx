import { SearchField } from "@denrei/kit/components/app/search-field"
import { cn } from "@denrei/kit/lib/utils"
import { ChevronDown, ChevronUp, X } from "lucide-react"
import { type KeyboardEvent, memo, useDeferredValue } from "react"
import { ControlButton } from "../../CanvasControls"
import { useBoard, useBoardUi } from "../board-ui"

const MAX_LENGTH = 200

/** The search field over the board. */
export function FindBar() {
    const { find } = useBoard()
    const isOpen = useBoardUi((ui) => ui.find !== undefined)
    const isPanelOpen = useBoardUi((ui) => ui.isPanelOpen)
    if (!isOpen) return null

    // Before the field gets the key, because Escape there only empties it.
    const onKey = (event: KeyboardEvent) => {
        const isInField = event.target instanceof HTMLInputElement
        if (event.key === "Escape") find.close()
        else if (event.key !== "Enter" || !isInField || event.nativeEvent.isComposing) return
        else if (event.shiftKey) find.previous()
        else find.next()
        event.preventDefault()
        event.stopPropagation()
    }

    return (
        <search
            onKeyDownCapture={onKey}
            className={cn(
                "absolute top-3 left-1/2 z-7 flex w-80 max-w-[calc(100%-1.5rem)] -translate-x-1/2 flex-wrap items-center gap-controls-0.5 rounded-xl border border-line-secondary bg-popover p-1 shadow-medium",
                isPanelOpen && "@xl/board:left-[calc(50%-8.5rem)]",
            )}
        >
            <FindField />
            <ControlButton label="Previous match" onClick={find.previous}>
                <ChevronUp />
            </ControlButton>
            <ControlButton label="Next match" onClick={find.next}>
                <ChevronDown />
            </ControlButton>
            <ControlButton label="Close" onClick={find.close}>
                <X />
            </ControlButton>
            <FindStatus />
        </search>
    )
}

function FindField() {
    const { ui } = useBoard()
    return (
        <SearchField
            label="Find on the board"
            placeholder="Find on the board…"
            value={useBoardUi((state) => state.find) ?? ""}
            onValueChange={(find) => ui.set({ find })}
            maxLength={MAX_LENGTH}
            enterKeyHint="search"
            autoComplete="off"
            className="w-auto flex-1"
        />
    )
}

/** Looks after the letter is on the screen, so a large board does not slow down typing. */
function FindStatus() {
    const { find } = useBoard()
    const query = useDeferredValue(useBoardUi((ui) => ui.find) ?? "")
    return (
        <p role="status" className="w-full px-2 text-fg-tertiary text-ui not-empty:pt-1 not-empty:pb-1.5">
            <NothingFound query={query} has={find.has} />
        </p>
    )
}

type NothingFoundProps = { query: string; has: (query: string) => boolean }

const NothingFound = memo(function NothingFound({ query, has }: NothingFoundProps) {
    return query.trim() && !has(query) ? "Nothing on the board has this text." : null
})

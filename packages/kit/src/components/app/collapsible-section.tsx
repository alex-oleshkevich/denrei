import { ChevronRight } from "lucide-react"
import { type ReactNode, useId, useState } from "react"
import { cn } from "../../lib/utils"
import { ProgressRing } from "./progress-ring"

/** For an icon button that shows its text label on phones, such as a section's add action. */
export const labeledOnPhone = "max-md:w-auto max-md:gap-1 max-md:px-2.5"

export type CollapsibleSectionProps = {
    title: string
    storageKey: string
    progress?: { value: number; max: number }
    actions?: ReactNode
    forceOpen?: boolean
    children: ReactNode
}

function readOpen(key: string): boolean {
    try {
        return localStorage.getItem(key) !== "0"
    } catch {
        return true
    }
}

export function CollapsibleSection({
    title,
    storageKey,
    progress,
    actions,
    forceOpen = false,
    children,
}: CollapsibleSectionProps) {
    const bodyId = useId()
    const [open, setOpen] = useState(() => readOpen(storageKey))
    const empty = children === null
    const isOpen = !empty && (open || forceOpen)
    const toggle = () => {
        setOpen(!open)
        try {
            localStorage.setItem(storageKey, open ? "0" : "1")
        } catch {
            // storage unavailable (private mode): the choice lasts for this view only
        }
    }
    return (
        <section className={cn("group/section", !empty && "border-line-secondary border-t pt-2.5")}>
            <div
                className={cn("flex h-prop items-center max-md:h-touch", empty ? "gap-1 text-fg-tertiary" : "gap-2.5")}
            >
                {empty ? (
                    title
                ) : (
                    <button
                        type="button"
                        aria-expanded={isOpen}
                        aria-controls={bodyId}
                        onClick={toggle}
                        className="press-row -ml-2 flex h-prop min-w-0 flex-1 max-md:h-touch items-center gap-2 rounded-lg px-2 text-left text-ui outline-none transition-colors duration-150 hover:bg-band hover:duration-0 focus-visible:ring-2 focus-visible:ring-focus @2xl/main:-ml-[30px]"
                    >
                        <ChevronRight
                            className={cn(
                                "size-3.5 shrink-0 text-fg-tertiary transition-transform",
                                isOpen && "rotate-90",
                            )}
                        />
                        <span className="truncate font-semibold text-fg-primary text-row">{title}</span>
                        {progress && (
                            <ProgressRing
                                value={progress.value}
                                max={progress.max}
                                label={`${progress.value} of ${progress.max}`}
                            />
                        )}
                    </button>
                )}
                {actions && (
                    <div
                        className={cn(
                            "flex items-center",
                            empty
                                ? "gap-controls-1"
                                : "gap-controls-0.5 opacity-0 group-focus-within/section:opacity-100 group-hover/section:opacity-100 has-data-popup-open:opacity-100 pointer-coarse:opacity-100",
                        )}
                    >
                        {actions}
                    </div>
                )}
            </div>
            {isOpen && (
                <div id={bodyId} className="mt-1 mb-4 min-w-0 group-last/section:mb-0">
                    {children}
                </div>
            )}
        </section>
    )
}

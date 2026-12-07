import { ChevronRight } from "lucide-react"
import { type ReactNode, useId, useState } from "react"
import { cn } from "../../lib/utils"

const RING_RADIUS = 5
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS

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
    const isOpen = open || forceOpen
    const toggle = () => {
        setOpen(!open)
        try {
            localStorage.setItem(storageKey, open ? "0" : "1")
        } catch {
            // storage unavailable (private mode): the choice lasts for this view only
        }
    }
    return (
        <section className="group/section">
            <div className="flex h-prop items-center gap-2.5">
                <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={bodyId}
                    onClick={toggle}
                    className="flex h-prop min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 text-left text-ui outline-none transition-colors duration-150 hover:bg-band hover:duration-0 focus-visible:ring-2 focus-visible:ring-focus"
                >
                    <ChevronRight
                        className={cn("size-3.5 shrink-0 text-fg-tertiary transition-transform", isOpen && "rotate-90")}
                    />
                    <span className="truncate font-medium text-fg-secondary">{title}</span>
                    {progress && <ProgressRing value={progress.value} max={progress.max} />}
                </button>
                {actions && (
                    <div className="flex items-center gap-0.5 opacity-0 group-focus-within/section:opacity-100 group-hover/section:opacity-100 has-data-popup-open:opacity-100 pointer-coarse:opacity-100">
                        {actions}
                    </div>
                )}
            </div>
            {isOpen && (
                <div id={bodyId} className="mt-2 mb-4 min-w-0 pl-6 group-last/section:mb-0">
                    {children}
                </div>
            )}
        </section>
    )
}

type ProgressRingProps = { value: number; max: number }

function ProgressRing({ value, max }: ProgressRingProps) {
    return (
        <svg viewBox="0 0 14 14" role="img" aria-label={`${value} of ${max}`} className="size-3 shrink-0 -rotate-90">
            <circle cx="7" cy="7" r={RING_RADIUS} fill="none" strokeWidth="2" className="stroke-line-secondary" />
            <circle
                cx="7"
                cy="7"
                r={RING_RADIUS}
                fill="none"
                strokeWidth="2"
                strokeDasharray={`${(RING_CIRCUMFERENCE * value) / max} ${RING_CIRCUMFERENCE}`}
                strokeLinecap="round"
                className="stroke-brand"
            />
        </svg>
    )
}

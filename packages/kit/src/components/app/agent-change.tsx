// What an agent just changed: rows and values move once, tinted, with the agent's avatar.
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react"
import { cn } from "../../lib/utils"
import { Person, type PersonData } from "./people"

/** A change an agent just made. `at` is its `performance.now()`. */
export type AgentChange = { agent: PersonData; at: number; isRemoval?: boolean }

export const CHANGE_SHOWN_MS = 2000
export const LEAVE_MS = 350
// What mounts later than this after a change was not added by it.
const ARRIVAL_WINDOW_MS = 500

const justMadeBy = (change: AgentChange | undefined) =>
    change && performance.now() - change.at < ARRIVAL_WINDOW_MS ? change : undefined

/**
 * The motion of one row. It rises in when the change mounted it, and is tinted with the agent's avatar when
 * `value` changed while it was on screen. Give `className` to the row (positioned) and put `badge` inside it.
 */
export function useAgentMotion(value: unknown, change: AgentChange | undefined, badgeClassName?: string) {
    const [arrival] = useState(() => justMadeBy(change))
    const [seen, setSeen] = useState<{ value: unknown; by?: AgentChange }>({ value })
    if (seen.value !== value) setSeen({ value, by: change })
    else if (seen.by && !change) setSeen({ value })

    const isChanged = Boolean(seen.value === value ? seen.by : change)
    const shown = change && (change.isRemoval || isChanged || change === arrival) ? change : undefined
    return {
        className: cn(arrival && "change-in", shown && (shown.isRemoval ? "change-out" : "change-tint")),
        badge: shown && !shown.isRemoval && (
            <span
                key={shown.at}
                aria-hidden
                className={cn(
                    "change-badge pointer-events-none absolute top-1/2 right-2 z-[2] flex -translate-y-1/2",
                    badgeClassName,
                )}
            >
                <Person person={shown.agent} size={16} />
            </span>
        ),
    }
}

export type ValueSwapProps = {
    value: unknown
    /** Whether a new `value` slides in. Without it the content swaps at once. */
    isLive: boolean
    truncates?: boolean
    children: ReactNode
}

/** Slides the old content out and the new one in when `value` changes. */
export function ValueSwap({ value, isLive, truncates, children }: ValueSwapProps) {
    const previous = useRef({ value, children })
    const [old, setOld] = useState<{ children: ReactNode }>()
    useLayoutEffect(() => {
        const last = previous.current
        previous.current = { value, children }
        if (last.value !== value && isLive) setOld(last)
    })
    // Rows that no agent is changing stay as they are, with no wrapper.
    if (!isLive && !old) return children
    const cell = cn("col-start-1 row-start-1 min-w-0", truncates && "truncate")

    return (
        <span className={cn("grid min-w-0 grid-cols-[minmax(0,1fr)]", old && "overflow-hidden")}>
            {old && (
                <span aria-hidden className={cn(cell, "change-swap-out")} onAnimationEnd={() => setOld(undefined)}>
                    {old.children}
                </span>
            )}
            <span key={String(value)} className={cn(cell, old && "change-swap-in")}>
                {children}
            </span>
        </span>
    )
}

export type ChangeItemProps = { change?: AgentChange; isLeaving?: boolean; children: ReactNode }

/** A small part of a value, such as a label: it scales in when the change added it and fades out when leaving. */
export function ChangeItem({ change, isLeaving, children }: ChangeItemProps) {
    const [arrival] = useState(() => justMadeBy(change))
    return (
        <span className={cn("inline-flex min-w-0", isLeaving ? "change-out" : arrival && "change-pop")}>
            {children}
        </span>
    )
}

/** Keeps what an agent took out of a list in its place for the fade out. `keyOf` must be stable. */
export function useLeaving<T>(items: readonly T[], keyOf: (item: T) => string, isLive: boolean) {
    const previous = useRef(items)
    const [removed, setRemoved] = useState<readonly { item: T; index: number }[]>([])
    useLayoutEffect(() => {
        const keys = new Set(items.map(keyOf))
        const gone = previous.current.flatMap((item, index) => (keys.has(keyOf(item)) ? [] : [{ item, index }]))
        previous.current = items
        if (isLive && gone.length) setRemoved(gone)
    }, [items, keyOf, isLive])
    useEffect(() => {
        if (!removed.length) return
        const timer = setTimeout(() => setRemoved([]), LEAVE_MS)
        return () => clearTimeout(timer)
    }, [removed])

    const shown = [...items]
    const leavingKeys = new Set<string>()
    for (const { item, index } of removed) {
        const key = keyOf(item)
        if (items.some((current) => keyOf(current) === key)) continue
        shown.splice(index, 0, item)
        leavingKeys.add(key)
    }
    return { items: shown, leavingKeys }
}

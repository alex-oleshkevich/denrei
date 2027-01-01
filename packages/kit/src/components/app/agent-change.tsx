import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react"
import { cn } from "../../lib/utils"
import { Person, type PersonData } from "./people"

/** A change an agent just made. `at` is its `performance.now()`. */
export type AgentChange = { agent: PersonData; at: number; isRemoval?: boolean }

export const CHANGE_SHOWN_MS = 2000
export const LEAVE_MS = 350
/**
 * A small badge in the top corner, for chips and rows whose text reaches the right side. It stays inside the box,
 * where no sticky header or scroll edge hides it.
 */
export const CORNER_BADGE = "top-0 right-0 translate-y-0 *:origin-top-right *:scale-75"
/**
 * A badge at the left edge, for rows with actions on the right side. On a phone their content starts close to that
 * edge, so the avatar is smaller there.
 */
export const START_BADGE = "right-auto left-0 max-md:*:origin-left max-md:*:scale-75"
const NO_KEYS: ReadonlySet<string> = new Set()
// The data of a change renders right after its mark, so what happens later than this was not altered by it.
const ALTERED_WINDOW_MS = 500

const justMade = (change: AgentChange | undefined) =>
    change && performance.now() - change.at < ALTERED_WINDOW_MS ? change : undefined

/**
 * The motion of one row or value: tinted with the agent's avatar when a change altered `value` or mounted it,
 * rising in in the second case. Give `className` to the element (positioned) and put `badge` inside it.
 */
export function useAgentMotion(value: unknown, change: AgentChange | undefined, badgeClassName?: string) {
    const [arrival] = useState(() => justMade(change))
    const [altered, setAltered] = useState({ value, by: arrival, isAgain: false })
    // CSS restarts an animation only under a new name, so each further change of the value swaps the name.
    if (altered.value !== value)
        setAltered({ value, by: justMade(change), isAgain: Boolean(altered.by) && !altered.isAgain })
    else if (altered.by && !change) setAltered({ value, by: undefined, isAgain: false })

    // A later change of the same record leaves `altered.by` as it is, so nothing here plays again.
    const shown = change?.isRemoval ? change : change && altered.by
    return {
        className:
            shown &&
            (shown.isRemoval
                ? "change-out"
                : cn("change-tint", altered.isAgain && "change-again", shown === arrival && "change-in")),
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
    /** A new `value` slides in when this change brought it. Otherwise the content swaps at once. */
    change?: AgentChange
    truncates?: boolean
    children: ReactNode
}

/** Slides the old content out and the new one in when `value` changes. */
export function ValueSwap({ value, change, truncates, children }: ValueSwapProps) {
    const previous = useRef({ value, children })
    const [old, setOld] = useState<{ children: ReactNode }>()
    useLayoutEffect(() => {
        const last = previous.current
        previous.current = { value, children }
        if (last.value !== value && justMade(change)) setOld(last)
    })
    // No `animationend` comes under `display: none`, and a value kept there would slide out much later.
    if (old && !change) setOld(undefined)
    // Rows that no agent is changing stay as they are, with no wrapper.
    if (!change && !old) return children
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
    const [arrival, setArrival] = useState(() => justMade(change))
    if (arrival && !change) setArrival(undefined)
    // One write can send two deltas, so the mark that made the pop may be replaced while it runs.
    return (
        <span className={cn("inline-flex min-w-0", isLeaving ? "change-out" : arrival && change && "change-pop")}>
            {children}
        </span>
    )
}

/**
 * Keeps what an agent took out of a list in its place for the fade out, and names what it put in. `items` and `keyOf`
 * must be stable.
 */
export function useLeaving<T>(items: readonly T[], keyOf: (item: T) => string, change: AgentChange | undefined) {
    type Seen = {
        items: readonly T[]
        removed: readonly { item: T; index: number }[]
        addedKeys: ReadonlySet<string>
    }
    // What is there at the mount was not put in: a row that a change remounts must not animate all its parts.
    const [last, setLast] = useState<Seen>({ items, removed: [], addedKeys: NO_KEYS })
    // Adjusted during the render, so that a removed item never unmounts before its fade out.
    if (last.items !== items) {
        const keys = new Set(items.map(keyOf))
        const lastKeys = new Set(last.items.map(keyOf))
        const gone = last.items.flatMap((item, index) => (keys.has(keyOf(item)) ? [] : [{ item, index }]))
        const added = [...keys].filter((key) => !lastKeys.has(key))
        const isByAgent = justMade(change)
        setLast({
            items,
            removed: gone.length && isByAgent ? gone : last.removed,
            addedKeys: added.length && isByAgent ? new Set(added) : last.addedKeys,
        })
    } else if (last.addedKeys.size && !change) setLast({ ...last, addedKeys: NO_KEYS })
    const { removed, addedKeys } = last
    useEffect(() => {
        if (!removed.length) return
        const timer = setTimeout(() => setLast((current) => ({ ...current, removed: [] })), LEAVE_MS)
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
    return { items: shown, leavingKeys, addedKeys }
}

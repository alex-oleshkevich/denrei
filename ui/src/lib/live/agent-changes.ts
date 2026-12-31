import { type AgentChange, CHANGE_SHOWN_MS } from "@denrei/kit/components/app/agent-change"
import { hueFor } from "@denrei/kit/components/app/initial-mark"
import { type ReactNode, useSyncExternalStore } from "react"
import { type AgentWriter, type Change, hasEffect, isRemoval } from "./frames"

const marks = new Map<string, AgentChange>()
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
    listeners.add(listener)
    return () => void listeners.delete(listener)
}

function notify() {
    for (const listener of listeners) listener()
}

/** Records who wrote the records of one delta. A delta by no agent takes an earlier mark away. */
export function markAgentChanges(delta: readonly Change[], writer: AgentWriter | null) {
    const changes = delta.filter(hasEffect)
    if (!writer) {
        let isCleared = false
        for (const { id } of changes) isCleared = marks.delete(id) || isCleared
        if (isCleared) notify()
        return
    }

    const agent = { name: writer.name, hue: hueFor(writer.user_id), agent: true }
    const at = performance.now()
    const removedIds = new Set(changes.filter(isRemoval).map(({ id }) => id))
    for (const { id } of changes) marks.set(id, { agent, at, isRemoval: removedIds.has(id) })
    notify()

    setTimeout(() => {
        for (const { id } of changes) if (marks.get(id)?.at === at) marks.delete(id)
        notify()
    }, CHANGE_SHOWN_MS)
}

export const isAgentRemoval = (id: string) => marks.get(id)?.isRemoval === true

/** The change an agent just made to this record. Only the callers of a changed record render again. */
export function useAgentChange(id: string | undefined): AgentChange | undefined {
    return useSyncExternalStore(subscribe, () => (id ? marks.get(id) : undefined))
}

type WithAgentChangeProps = { id: string; children: (change: AgentChange | undefined) => ReactNode }

/** `useAgentChange` for one item of a list that is not a component of its own. */
export function WithAgentChange({ id, children }: WithAgentChangeProps) {
    return children(useAgentChange(id))
}

import { type AgentChange, CHANGE_SHOWN_MS } from "@denrei/kit/components/app/agent-change"
import { hueFor } from "@denrei/kit/components/app/initial-mark"
import { type ReactNode, useCallback, useSyncExternalStore } from "react"
import { type AgentWriter, type Change, hasEffect, isRemoval } from "./frames"

type Delta = { changes: readonly Change[]; agent: AgentWriter | null }

// Keyed by model and record: the criteria and the relations of an issue carry the id of the issue.
const marks = new Map<string, AgentChange>()
const listeners = new Map<string, Set<() => void>>()
const markKey = (model: string, id: string) => `${model}/${id}`

function notify(keys: readonly string[]) {
    for (const key of keys) for (const listener of listeners.get(key) ?? []) listener()
}

/** The mark of each record that the deltas write. A record with more than one writer, a person or an agent, has none. */
function writtenMarks(deltas: readonly Delta[], at: number) {
    const written = new Map<string, AgentChange | undefined>()
    // `undefined` is a person, or more than one writer.
    const writerIds = new Map<string, string | undefined>()
    for (const { changes, agent: writer } of deltas) {
        const agent = writer && { name: writer.name, hue: hueFor(writer.user_id), agent: true }
        for (const change of changes.filter(hasEffect)) {
            const key = markKey(change.model, change.id)
            // Two writers of one record in one render: its fields cannot be told apart.
            const isOneWriter = !writerIds.has(key) || writerIds.get(key) === writer?.user_id
            writerIds.set(key, isOneWriter ? writer?.user_id : undefined)
            written.set(key, agent && isOneWriter ? { agent, at, isRemoval: isRemoval(change) } : undefined)
        }
    }
    return written
}

/**
 * Records who wrote the records of the deltas that go to the screen together. A record that a person wrote loses its
 * mark. Call the result once their rows have rendered: the marks last from then.
 */
export function markAgentChanges(deltas: readonly Delta[]) {
    const at = performance.now()
    const written = writtenMarks(deltas, at)
    const changed: string[] = []
    for (const [key, mark] of written) {
        if (mark) marks.set(key, mark)
        else if (!marks.delete(key)) continue
        changed.push(key)
    }
    notify(changed)

    return () => {
        for (const mark of written.values()) if (mark) mark.isOnScreen = true
        setTimeout(() => {
            const expired = changed.filter((key) => marks.get(key)?.at === at)
            for (const key of expired) marks.delete(key)
            notify(expired)
        }, CHANGE_SHOWN_MS)
    }
}

export const isAgentRemoval = (model: string, id: string) => marks.get(markKey(model, id))?.isRemoval === true

/** The change an agent just made to this record. Only the callers of a changed record hear of it. */
export function useAgentChange(model: string, id: string): AgentChange | undefined {
    const key = markKey(model, id)
    const subscribe = useCallback(
        (listener: () => void) => {
            const ofKey = listeners.get(key) ?? new Set<() => void>()
            listeners.set(key, ofKey.add(listener))
            return () => {
                ofKey.delete(listener)
                if (!ofKey.size) listeners.delete(key)
            }
        },
        [key],
    )
    return useSyncExternalStore(subscribe, () => marks.get(key))
}

type WithAgentChangeProps = { model: string; id: string; children: (change: AgentChange | undefined) => ReactNode }

/** `useAgentChange` for one item of a list that is not a component of its own. */
export function WithAgentChange({ model, id, children }: WithAgentChangeProps) {
    return children(useAgentChange(model, id))
}

const PROTOCOL_VERSION = 1

export type ChangeAction = "I" | "U" | "D"

export type Change = {
    model: string
    id: string
    action: ChangeAction
    data: Record<string, unknown> | null
    syncId: number
}

/** The agent that made a delta. */
export type AgentWriter = { user_id: string; name: string }

/** A trashed issue arrives as an update whose data has `deleted_at`. */
export const isRemoval = ({ action, data }: Change) => action === "D" || Boolean(data?.deleted_at)

/** An update whose row the server could not load changes nothing on screen. */
export const hasEffect = ({ action, data }: Change) => action === "D" || data !== null

export type Frame =
    | { type: "hello"; syncId: number }
    | { type: "delta"; syncId: number; agent: AgentWriter | null; changes: Change[] }
    | { type: "resync" }

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value)

function parseChange(value: unknown, syncId: number): Change | null {
    if (!isRecord(value)) return null
    const { model, id, action, data } = value
    if (typeof model !== "string" || typeof id !== "string") return null
    if (action !== "I" && action !== "U" && action !== "D") return null
    return { model, id, action, data: isRecord(data) ? data : null, syncId }
}

function parseAgent(value: unknown): AgentWriter | null {
    if (!isRecord(value)) return null
    const { user_id, name } = value
    return typeof user_id === "string" && typeof name === "string" ? { user_id, name } : null
}

export function parseFrame(raw: unknown): Frame | null {
    if (typeof raw !== "string") return null
    let value: unknown
    try {
        value = JSON.parse(raw)
    } catch {
        return null
    }
    if (!isRecord(value) || value.v !== PROTOCOL_VERSION) return null

    if (value.type === "resync") return { type: "resync" }
    if (typeof value.sync_id !== "number") return null
    if (value.type === "hello") return { type: "hello", syncId: value.sync_id }
    if (value.type === "delta" && Array.isArray(value.changes)) {
        const syncId = value.sync_id
        const changes = value.changes.flatMap((change) => parseChange(change, syncId) ?? [])
        return { type: "delta", syncId, agent: parseAgent(value.agent), changes }
    }
    return null
}

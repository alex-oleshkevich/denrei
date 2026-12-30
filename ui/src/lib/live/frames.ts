const PROTOCOL_VERSION = 1

export type ChangeAction = "I" | "U" | "D"

export type Change = {
    model: string
    id: string
    action: ChangeAction
    data: Record<string, unknown> | null
    syncId: number
}

export type Frame =
    | { type: "hello"; syncId: number }
    | { type: "delta"; syncId: number; changes: Change[] }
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
        return { type: "delta", syncId, changes }
    }
    return null
}

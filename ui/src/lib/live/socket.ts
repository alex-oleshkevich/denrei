import type { TokenGetter } from "@/lib/api"

const PROTOCOL_VERSION = 1
const CLOSE_UNAUTHENTICATED = 4401
const CLOSE_FORBIDDEN = 4403
const SOCKET_OPEN = 1
const BACKOFF_BASE_MS = 500
const BACKOFF_CAP_MS = 30_000
const STABLE_OPEN_MS = 10_000

export type SocketState = "connecting" | "open" | "closed" | "forbidden"

export type LiveSocketOptions = {
    url: string
    getToken: TokenGetter
    onMessage: (data: unknown) => void
    onState: (state: SocketState) => void
    onSessionEnded: () => void
    createSocket?: (url: string) => WebSocket
    reconnects?: (code: number, reason: string) => boolean
}

/** Full jitter: a crowd of tabs that lost the same server spreads out instead of retrying together. */
export function backoffDelay(attempt: number, random = Math.random()): number {
    return random * Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** attempt)
}

export function openLiveSocket({
    url,
    getToken,
    onMessage,
    onState,
    onSessionEnded,
    createSocket = (target) => new WebSocket(target),
    reconnects = () => true,
}: LiveSocketOptions): { close: () => void; reconnect: () => void } {
    let socket: WebSocket | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    let stableTimer: ReturnType<typeof setTimeout> | undefined
    let attempt = 0
    let stopped = false

    function connect() {
        onState("connecting")
        const current = createSocket(url)
        socket = current

        current.onopen = async () => {
            const token = await getToken().catch(() => null)
            if (stopped || socket !== current || current.readyState !== SOCKET_OPEN) return
            if (token) current.send(JSON.stringify({ v: PROTOCOL_VERSION, type: "auth", token }))
            onState("open")
            stableTimer = setTimeout(() => {
                attempt = 0
            }, STABLE_OPEN_MS)
        }
        current.onmessage = (event) => socket === current && onMessage(event.data)
        current.onclose = (event) => {
            if (stopped || socket !== current) return
            clearTimeout(stableTimer)
            if (event.code === CLOSE_FORBIDDEN) return onState("forbidden")
            onState("closed")
            if (event.code === CLOSE_UNAUTHENTICATED) onSessionEnded()
            if (reconnects(event.code, event.reason)) timer = setTimeout(connect, backoffDelay(attempt++))
        }
    }

    connect()

    return {
        close: () => {
            stopped = true
            clearTimeout(timer)
            clearTimeout(stableTimer)
            socket?.close()
        },
        // Drops a socket that stopped answering without waiting for its close, which may never come.
        reconnect: () => {
            const dead = socket
            socket = undefined
            dead?.close()
            clearTimeout(stableTimer)
            onState("closed")
            timer = setTimeout(connect, backoffDelay(attempt++))
        },
    }
}

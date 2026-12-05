import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { FakeSocket } from "./fake-socket"
import { backoffDelay, openLiveSocket } from "./socket"

const URL = "/api/workspaces/acme/ws"

function start(getToken: () => Promise<string | null> = async () => null) {
    const callbacks = { onMessage: vi.fn(), onState: vi.fn(), onSessionEnded: vi.fn() }
    const stop = openLiveSocket({ url: URL, getToken, createSocket: FakeSocket.create, ...callbacks })
    return { stop, ...callbacks }
}

beforeEach(() => {
    FakeSocket.instances = []
    vi.useFakeTimers()
})

afterEach(() => vi.useRealTimers())

test("GIVEN a Clerk token WHEN the socket opens THEN the first frame is auth; a cookie session sends nothing", async () => {
    const clerk = start(async () => "tok")
    const socket = FakeSocket.instances[0]
    await socket?.open()
    expect(socket?.url).toBe(URL)
    expect(socket?.sent).toEqual([JSON.stringify({ v: 1, type: "auth", token: "tok" })])
    clerk.stop()

    start()
    await FakeSocket.instances[1]?.open()
    expect(FakeSocket.instances[1]?.sent).toEqual([])
})

test("GIVEN an open socket WHEN stopped THEN it closes and no reconnect timer remains", async () => {
    const { stop } = start()
    const socket = FakeSocket.instances[0]
    await socket?.open()
    stop()
    socket?.drop(1006)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(socket?.closed).toBe(true)
    expect(FakeSocket.instances).toHaveLength(1)
})

test("GIVEN close 4401 THEN the session-ended handler runs and it reconnects", async () => {
    const { onSessionEnded } = start()
    FakeSocket.instances[0]?.drop(4401)
    expect(onSessionEnded).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(FakeSocket.instances).toHaveLength(2)
})

test("GIVEN close 4403 THEN the state is forbidden and it never reconnects", async () => {
    const { onState } = start()
    FakeSocket.instances[0]?.drop(4403)
    await vi.advanceTimersByTimeAsync(120_000)
    expect(onState).toHaveBeenLastCalledWith("forbidden")
    expect(FakeSocket.instances).toHaveLength(1)
})

test("GIVEN any other close THEN it reconnects with growing delays capped at 30 s", async () => {
    vi.spyOn(Math, "random").mockReturnValue(1)
    start()
    FakeSocket.instances[0]?.drop(1011)
    await vi.advanceTimersByTimeAsync(499)
    expect(FakeSocket.instances).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(FakeSocket.instances).toHaveLength(2)

    expect([0, 1, 2, 6, 7, 20].map((attempt) => backoffDelay(attempt, 1))).toEqual([
        500, 1000, 2000, 30_000, 30_000, 30_000,
    ])
    expect(backoffDelay(3, 0)).toBe(0)
})

test("GIVEN a socket stayed open for 10 s THEN the backoff starts over; a short-lived one does not", async () => {
    vi.spyOn(Math, "random").mockReturnValue(1)
    start()
    FakeSocket.instances[0]?.drop(1011)
    await vi.advanceTimersByTimeAsync(500)
    await FakeSocket.instances[1]?.open()
    FakeSocket.instances[1]?.receive({ type: "hello", sync_id: 1 })
    FakeSocket.instances[1]?.drop(1011)
    await vi.advanceTimersByTimeAsync(500)
    expect(FakeSocket.instances).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(500)
    expect(FakeSocket.instances).toHaveLength(3)

    await FakeSocket.instances[2]?.open()
    await vi.advanceTimersByTimeAsync(10_000)
    FakeSocket.instances[2]?.drop(1011)
    await vi.advanceTimersByTimeAsync(500)
    expect(FakeSocket.instances).toHaveLength(4)
})

test("GIVEN the token arrives after the socket was replaced or stopped THEN it never reports open", async () => {
    let release: (token: string | null) => void = () => {}
    const { stop, onState } = start(() => new Promise((resolve) => (release = resolve)))
    const socket = FakeSocket.instances[0]
    const opening = socket?.open()
    stop()
    release("tok")
    await opening
    expect(onState).not.toHaveBeenCalledWith("open")
    expect(socket?.sent).toEqual([])
})

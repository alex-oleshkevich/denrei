import { QueryClient, QueryObserver } from "@tanstack/react-query"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { FakeSocket } from "./fake-socket"
import type { Change } from "./frames"
import { createLiveSync, workspaceQueryKey } from "./sync"

const flushed = () => new Promise((resolve) => setTimeout(resolve, 0))

function setup(scheduleFrame: (callback: () => void) => void = (callback) => queueMicrotask(callback)) {
    const queryClient = new QueryClient()
    const sync = createLiveSync({ queryClient, scheduleFrame })
    const applied: Change[][] = []
    const queryKey = workspaceQueryKey("acme", "member")
    sync.register("acme", "member", { queryKey, apply: async (changes) => void applied.push(changes) })
    const stop = sync.connect({
        slug: "acme",
        getToken: async () => null,
        onState: () => {},
        onSessionEnded: () => {},
        createSocket: FakeSocket.create,
    })
    const socket = FakeSocket.instances.at(-1) as FakeSocket
    return { queryClient, sync, applied, queryKey, socket, stop }
}

const member = (id: string, action: "I" | "U" | "D" = "U", data: object | null = { id }) => ({
    model: "member",
    id,
    action,
    data,
})

beforeEach(() => {
    FakeSocket.instances = []
})

afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

test("GIVEN a delta THEN registered models receive its changes in one batch; unregistered models are ignored", async () => {
    const { socket, applied } = setup()
    socket.receive({
        type: "delta",
        sync_id: 1,
        changes: [member("a"), member("b", "D", null), { ...member("c"), model: "ghost" }],
    })
    socket.receive({ type: "delta", sync_id: 2, changes: [member("d", "I")] })
    await flushed()
    expect(applied).toHaveLength(1)
    expect(applied[0]?.map((change) => `${change.action}${change.id}`)).toEqual(["Ua", "Db", "Id"])
})

test("GIVEN malformed or unknown frames THEN nothing throws and nothing is applied", async () => {
    const { socket, applied, sync } = setup()
    for (const frame of [
        "{",
        "null",
        '"x"',
        '{"v":2,"type":"hello","sync_id":1}',
        '{"v":1,"type":"nope"}',
        '{"v":1,"type":"delta","sync_id":"x"}',
    ]) {
        expect(() => socket.receive(frame)).not.toThrow()
    }
    socket.receive({
        type: "delta",
        sync_id: 3,
        changes: [
            { model: "member", id: 1, action: "U" },
            { model: "member", id: "a", action: "X" },
        ],
    })
    await flushed()
    expect(applied).toEqual([])
    await sync.waitFor(0)
})

test("GIVEN a mutation with sync_id 5 THEN it waits for a delta with sync_id >= 5", async () => {
    const { socket, sync } = setup()
    await socket.open()
    let settled = false
    const mutation = sync.confirmed(async () => ({ sync_id: 5 })).then(() => (settled = true))
    await flushed()
    expect(settled).toBe(false)

    socket.receive({ type: "delta", sync_id: 4, changes: [member("a")] })
    await flushed()
    expect(settled).toBe(false)

    socket.receive({ type: "delta", sync_id: 6, changes: [member("a")] })
    await mutation
    expect(settled).toBe(true)
})

test("GIVEN an HTTP error THEN the mutation rejects so the optimistic state rolls back", async () => {
    const { socket, sync } = setup()
    await socket.open()
    await expect(sync.confirmed(() => Promise.reject(new Error("422")))).rejects.toThrow("422")
})

test("GIVEN a stopped sync THEN waiting mutations reject", async () => {
    const { socket, sync, stop } = setup()
    await socket.open()
    const mutation = sync.confirmed(async () => ({ sync_id: 9 }))
    await flushed()
    stop()
    await expect(mutation).rejects.toThrow("stopped")
})

test("GIVEN a query is fetching WHEN a delta arrives THEN it fetches once more after the fetch ends", async () => {
    const { queryClient, queryKey, socket } = setup()
    let release = () => {}
    const queryFn = vi.fn(() => new Promise<string[]>((resolve) => (release = () => resolve([]))))
    const first = queryClient.fetchQuery({ queryKey, queryFn, staleTime: 0 })
    socket.receive({ type: "delta", sync_id: 1, changes: [member("a")] })
    await flushed()
    expect(queryFn).toHaveBeenCalledTimes(1)

    release()
    await first
    await flushed()
    expect(queryFn).toHaveBeenCalledTimes(2)
    release()
})

test("GIVEN no fetch is running WHEN a delta arrives THEN nothing refetches", async () => {
    const { queryClient, queryKey, socket } = setup()
    const queryFn = vi.fn(async () => [])
    await queryClient.fetchQuery({ queryKey, queryFn })
    socket.receive({ type: "delta", sync_id: 1, changes: [member("a")] })
    await flushed()
    expect(queryFn).toHaveBeenCalledTimes(1)
})

async function activeQuery(queryClient: QueryClient, queryKey: readonly unknown[]) {
    const queryFn = vi.fn(async () => [])
    new QueryObserver(queryClient, { queryKey, queryFn }).subscribe(() => {})
    await flushed()
    return queryFn
}

test("GIVEN a first hello THEN workspace queries fetched before the socket opened refetch; later hellos at the same id do not", async () => {
    const { queryClient, queryKey, socket } = setup()
    const stale = await activeQuery(queryClient, queryKey)
    await new Promise((resolve) => setTimeout(resolve, 5))
    await socket.open()
    const fresh = await activeQuery(queryClient, workspaceQueryKey("acme", "fresh"))

    socket.receive({ type: "hello", sync_id: 7 })
    await flushed()
    expect(stale).toHaveBeenCalledTimes(2)
    expect(fresh).toHaveBeenCalledTimes(1)

    socket.receive({ type: "hello", sync_id: 7 })
    await flushed()
    expect(stale).toHaveBeenCalledTimes(2)
})

test("GIVEN hello is ahead or resync arrives THEN active queries of this workspace refetch", async () => {
    const { queryClient, queryKey, socket } = setup()
    const queryFn = await activeQuery(queryClient, queryKey)
    const other = await activeQuery(queryClient, workspaceQueryKey("other", "member"))

    socket.receive({ type: "hello", sync_id: 7 })
    await flushed()
    expect(queryFn).toHaveBeenCalledTimes(1)

    socket.receive({ type: "hello", sync_id: 9 })
    await flushed()
    expect(queryFn).toHaveBeenCalledTimes(2)

    socket.receive({ type: "resync", reason: "lagged" })
    await flushed()
    expect(queryFn).toHaveBeenCalledTimes(3)
    expect(other).toHaveBeenCalledTimes(1)
})

test("GIVEN a waiter WHEN resync arrives THEN it settles", async () => {
    const { socket, sync } = setup()
    const waiting = sync.waitFor(50)
    socket.receive({ type: "resync", reason: "lagged" })
    await waiting
})

test("GIVEN the socket was down for 5 s WHEN a mutation is confirmed THEN it rejects; before that it waits for open", async () => {
    vi.useFakeTimers()
    const { socket, sync } = setup()
    const request = vi.fn(async () => ({ sync_id: 1 }))

    const early = sync.confirmed(request)
    await vi.advanceTimersByTimeAsync(2000)
    await socket.open()
    socket.receive({ type: "delta", sync_id: 1, changes: [member("a")] })
    await vi.advanceTimersByTimeAsync(20)
    await early
    expect(request).toHaveBeenCalledOnce()

    socket.drop(1006)
    await vi.advanceTimersByTimeAsync(4000)
    const late = sync.confirmed(request).catch((error: Error) => error.message)
    await vi.advanceTimersByTimeAsync(1000)
    expect(await late).toContain("offline")
    expect(request).toHaveBeenCalledOnce()
})

test("GIVEN a forbidden close THEN pending waiters reject", async () => {
    const { socket, sync } = setup()
    const waiting = sync.waitFor(5)
    socket.drop(4403)
    await expect(waiting).rejects.toThrow()
})

test("GIVEN apply throws synchronously THEN the delta is contained and waiters still settle", async () => {
    const { socket, sync } = setup()
    sync.register("acme", "member", {
        queryKey: workspaceQueryKey("acme", "member"),
        apply: () => {
            throw new Error("SyncNotInitializedError")
        },
    })
    const waiting = sync.waitFor(3)
    socket.receive({ type: "delta", sync_id: 3, changes: [member("a")] })
    await waiting
})

test("GIVEN a delta is pending WHEN hello arrives THEN the delta is applied first", async () => {
    const { socket, applied } = setup(() => {})
    socket.receive({ type: "delta", sync_id: 1, changes: [member("a")] })
    expect(applied).toHaveLength(0)
    socket.receive({ type: "hello", sync_id: 1 })
    await flushed()
    expect(applied).toHaveLength(1)
})

test("GIVEN a hidden tab THEN deltas are applied on a timer instead of waiting for a frame", async () => {
    vi.stubGlobal("document", { hidden: true })
    const queryClient = new QueryClient()
    const sync = createLiveSync({ queryClient })
    const applied: Change[][] = []
    sync.register("acme", "member", {
        queryKey: workspaceQueryKey("acme", "member"),
        apply: async (changes) => void applied.push(changes),
    })
    sync.connect({
        slug: "acme",
        getToken: async () => null,
        onState: () => {},
        onSessionEnded: () => {},
        createSocket: FakeSocket.create,
    })
    FakeSocket.instances.at(-1)?.receive({ type: "delta", sync_id: 1, changes: [member("a")] })
    await flushed()
    expect(applied).toHaveLength(1)
})

test("GIVEN the workspace changes before a scheduled frame runs THEN the old connection's frame is never applied", async () => {
    const callbacks: (() => void)[] = []
    const queryClient = new QueryClient()
    const sync = createLiveSync({ queryClient, scheduleFrame: (callback) => callbacks.push(callback) })
    const applied: string[] = []
    for (const slug of ["a", "b"]) {
        sync.register(slug, "member", {
            queryKey: workspaceQueryKey(slug, "member"),
            apply: async (changes) => void applied.push(`${slug}:${changes.map((change) => change.id).join()}`),
        })
    }
    const connect = (slug: string) =>
        sync.connect({
            slug,
            getToken: async () => null,
            onState: () => {},
            onSessionEnded: () => {},
            createSocket: FakeSocket.create,
        })

    const stopA = connect("a")
    FakeSocket.instances.at(-1)?.receive({ type: "delta", sync_id: 1, changes: [member("from-a")] })
    stopA()
    connect("b")
    FakeSocket.instances.at(-1)?.receive({ type: "delta", sync_id: 1, changes: [member("from-b")] })
    for (const callback of callbacks) callback()
    await flushed()
    expect(applied).toEqual(["b:from-b"])
})

test("GIVEN a slow hello catch-up of workspace A WHEN the user switches to B THEN A finishing does not move B's sync id", async () => {
    const queryClient = new QueryClient()
    const sync = createLiveSync({ queryClient })
    const connect = (slug: string) =>
        sync.connect({
            slug,
            getToken: async () => null,
            onState: () => {},
            onSessionEnded: () => {},
            createSocket: FakeSocket.create,
        })
    let finishRefetch = () => {}
    let calls = 0
    new QueryObserver(queryClient, {
        queryKey: workspaceQueryKey("a", "member"),
        queryFn: () => {
            calls++
            return calls === 1 ? [] : new Promise<never[]>((resolve) => (finishRefetch = () => resolve([])))
        },
    }).subscribe(() => {})
    await new Promise((resolve) => setTimeout(resolve, 5))

    connect("a")
    const socketA = FakeSocket.instances.at(-1) as FakeSocket
    await socketA.open()
    socketA.receive({ type: "hello", sync_id: 9 })
    await flushed()
    connect("b")
    finishRefetch()
    await flushed()

    const settled = await Promise.race([sync.waitFor(5).then(() => true), flushed().then(() => false)])
    expect(settled).toBe(false)
})

test("GIVEN two listeners on one key and one unregisters THEN the other still receives changes", async () => {
    const { socket, sync, queryKey } = setup()
    const received: Change[][] = []
    const stopFirst = sync.register("acme", "chip", { queryKey, apply: async () => {} }, "link")
    sync.register("acme", "chip", { queryKey, apply: async (changes) => void received.push(changes) }, "link")
    stopFirst()
    socket.receive({ type: "delta", sync_id: 1, changes: [{ ...member("a"), model: "chip" }] })
    await sync.waitFor(1)
    expect(received).toHaveLength(1)
})

test("GIVEN a listener whose apply throws THEN its query is refetched and the sync id still advances", async () => {
    const { socket, sync, queryClient } = setup()
    const failingKey = workspaceQueryKey("acme", "broken")
    const refetch = vi.spyOn(queryClient, "refetchQueries").mockResolvedValue()
    sync.register("acme", "broken", {
        queryKey: failingKey,
        apply: async () => {
            throw new Error("delete of an absent row")
        },
    })
    socket.receive({ type: "delta", sync_id: 1, changes: [{ ...member("a"), model: "broken" }] })
    await sync.waitFor(1)
    expect(refetch).toHaveBeenCalledWith({ queryKey: failingKey, exact: true })
})

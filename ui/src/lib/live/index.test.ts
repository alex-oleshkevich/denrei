import { expect, test, vi } from "vitest"
import { FakeSocket } from "./fake-socket"
import { clearCollectionCaches, collectionCache, createWorkspaceCollection, liveSync } from "./index"

type Row = { id: string; n: number }

const flushed = () => new Promise((resolve) => setTimeout(resolve, 0))
const change = (id: string, action: "I" | "U" | "D", n = 0) => ({
    model: "row",
    id,
    action,
    data: action === "D" ? null : { id, n },
})

const makeRowCollection = () =>
    createWorkspaceCollection<Row>({ slug: "acme", model: "cached", queryFn: async () => [], getKey: (row) => row.id })

async function setup() {
    vi.stubGlobal("document", { hidden: false })
    vi.stubGlobal("requestAnimationFrame", (callback: () => void) => setTimeout(callback, 0))
    FakeSocket.instances = []
    const collection = createWorkspaceCollection<Row>({
        slug: "acme",
        model: "row",
        queryFn: async () => [{ id: "a", n: 1 }],
        getKey: (row) => row.id,
    })
    await collection.preload()
    liveSync.connect({
        slug: "acme",
        getToken: async () => null,
        onState: () => {},
        onSessionEnded: () => {},
        createSocket: FakeSocket.create,
    })
    return { collection, socket: FakeSocket.instances[0] as FakeSocket }
}

test("GIVEN two changes to one row and a delete of an unloaded row in one frame THEN all are applied correctly", async () => {
    const { collection, socket } = await setup()
    socket.receive({
        type: "delta",
        sync_id: 1,
        changes: [
            change("a", "U", 2),
            change("a", "U", 3),
            change("ghost", "D"),
            change("c", "I", 1),
            change("x", "I", 1),
            change("x", "D"),
        ],
    })
    await liveSync.waitFor(1)
    await flushed()
    expect(collection.get("a")?.n).toBe(3)
    expect(collection.get("c")?.n).toBe(1)
    expect(collection.has("x")).toBe(false)

    socket.receive({ type: "delta", sync_id: 2, changes: [change("a", "D")] })
    await liveSync.waitFor(2)
    await flushed()
    expect(collection.has("a")).toBe(false)
})

test("GIVEN the collection was cleaned up THEN later deltas neither throw nor block waiters", async () => {
    const { collection, socket } = await setup()
    await collection.cleanup()
    socket.receive({ type: "delta", sync_id: 5, changes: [change("a", "U", 9)] })
    await liveSync.waitFor(5)
})

test("GIVEN an update for a row the client never listed THEN the row is inserted", async () => {
    const { collection, socket } = await setup()
    socket.receive({ type: "delta", sync_id: 1, changes: [change("hidden", "U", 4)] })
    await liveSync.waitFor(1)
    await flushed()
    expect(collection.get("hidden")?.n).toBe(4)
})

test("GIVEN collections scoped to projects X and Y and a delta for X THEN Y does not get the row", async () => {
    vi.stubGlobal("document", { hidden: false })
    vi.stubGlobal("requestAnimationFrame", (callback: () => void) => setTimeout(callback, 0))
    FakeSocket.instances = []
    const scoped = (scope: string) =>
        createWorkspaceCollection<Row & { project: string }>({
            slug: "acme",
            model: "scoped",
            scope,
            queryFn: async () => [],
            getKey: (row) => row.id,
            accepts: (row) => row.project === scope,
        })
    const [x, y] = [scoped("x"), scoped("y")]
    await Promise.all([x.preload(), y.preload()])
    liveSync.connect({
        slug: "acme",
        getToken: async () => null,
        onState: () => {},
        onSessionEnded: () => {},
        createSocket: FakeSocket.create,
    })

    const socket = FakeSocket.instances[0] as FakeSocket
    socket.receive({
        type: "delta",
        sync_id: 1,
        changes: [{ model: "scoped", id: "r", action: "I", data: { id: "r", n: 1, project: "x" } }],
    })
    await liveSync.waitFor(1)
    await flushed()

    expect(x.has("r")).toBe(true)
    expect(y.has("r")).toBe(false)
})

test("GIVEN cached collections WHEN the caches are cleared THEN each is cleaned up and the next lookup builds a new one", async () => {
    const cache = collectionCache((collection: ReturnType<typeof makeRowCollection>) => collection)
    const first = cache("k", makeRowCollection)
    await first.preload()
    await clearCollectionCaches()
    expect(first.status).toBe("cleaned-up")
    expect(cache.peek("k")).toBeUndefined()
    expect(cache("k", makeRowCollection)).not.toBe(first)
})

import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { liveSync } from "@/lib/live"
import { FakeSocket } from "@/lib/live/fake-socket"
import { queryClient } from "@/lib/query-client"
import { createMemberCollections } from "./members-data"

const flushed = () => new Promise((resolve) => setTimeout(resolve, 0))
const ada = { user_id: "u1", name: "Ada", email: "ada@acme.dev", role: "member", status: "active" }
const list = {
    members: [ada],
    invitations: [{ invitation_id: "i1", email: "x@acme.dev", role: "member", invited_at: "2026-12-01T00:00:00Z" }],
}

const created: ReturnType<typeof createMemberCollections>[] = []

function setup(patch: () => Response) {
    vi.stubGlobal("document", { hidden: false, cookie: "" })
    vi.stubGlobal("requestAnimationFrame", (callback: () => void) => setTimeout(callback, 0))
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) =>
        init.method === "GET" ? Response.json(list) : patch(),
    )
    vi.stubGlobal("fetch", fetchMock)
    FakeSocket.instances = []
    const collections = createMemberCollections("acme", async () => null)
    created.push(collections)
    liveSync.connect({
        slug: "acme",
        getToken: async () => null,
        onState: () => {},
        onSessionEnded: () => {},
        createSocket: FakeSocket.create,
    })
    return { collections, fetchMock, socket: FakeSocket.instances[0] as FakeSocket }
}

beforeEach(() => vi.useRealTimers())
afterEach(async () => {
    await Promise.all(
        created.splice(0).flatMap(({ members, invitations }) => [members.cleanup(), invitations.cleanup()]),
    )
    vi.unstubAllGlobals()
    queryClient.clear()
})

test("GIVEN one GET THEN members and invitations are split and the list is fetched once", async () => {
    const { collections, fetchMock } = setup(() => Response.json({}))
    await Promise.all([collections.members.preload(), collections.invitations.preload()])

    expect(collections.invitations.has("i1")).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
})

test("GIVEN a role change THEN it shows at once and stays once the delta confirms it", async () => {
    const { collections, socket } = setup(() => Response.json({ sync_id: 1 }))
    await collections.members.preload()
    await socket.open()
    socket.receive({ type: "hello", sync_id: 0 })

    const tx = collections.members.update("u1", (draft) => {
        draft.role = "admin"
    })
    expect(collections.members.get("u1")?.role).toBe("admin")

    await flushed()
    socket.receive({
        type: "delta",
        sync_id: 1,
        changes: [{ model: "workspace_members", id: "u1", action: "U", data: { ...ada, role: "admin" } }],
    })
    await tx.when("settled")
    expect(collections.members.get("u1")?.role).toBe("admin")
})

test("GIVEN the server refuses a role change THEN the row rolls back", async () => {
    const { collections, socket } = setup(() => Response.json({ message: "No" }, { status: 422 }))
    await collections.members.preload()
    await socket.open()
    socket.receive({ type: "hello", sync_id: 0 })

    const tx = collections.members.update("u1", (draft) => {
        draft.role = "admin"
    })
    await expect(tx.when("settled")).rejects.toBeDefined()
    expect(collections.members.get("u1")?.role).toBe("member")
})

test("GIVEN a revoked invitation WHEN its delete delta arrives THEN it stays gone once settled", async () => {
    const { collections, socket } = setup(() => Response.json({ sync_id: 1 }))
    await collections.invitations.preload()
    await socket.open()
    socket.receive({ type: "hello", sync_id: 0 })

    const tx = collections.invitations.delete("i1")
    await flushed()
    socket.receive({
        type: "delta",
        sync_id: 1,
        changes: [{ model: "workspace_invitations", id: "i1", action: "D", data: null }],
    })
    await tx.when("settled")

    expect(collections.invitations.has("i1")).toBe(false)
})

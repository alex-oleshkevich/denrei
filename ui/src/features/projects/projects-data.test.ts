import { expect, test, vi } from "vitest"
import { liveSync } from "@/lib/live"
import { FakeSocket } from "@/lib/live/fake-socket"
import { queryClient } from "@/lib/query-client"
import { createProjectCollection } from "./projects-data"

vi.mock("@/lib/api", () => ({ api: async () => [] }))

const flushed = () => new Promise((resolve) => setTimeout(resolve, 0))

async function connected() {
    vi.stubGlobal("document", { hidden: false })
    vi.stubGlobal("requestAnimationFrame", (callback: () => void) => setTimeout(callback, 0))
    FakeSocket.instances = []
    await createProjectCollection("acme", async () => null).preload()
    liveSync.connect({
        slug: "acme",
        getToken: async () => null,
        onState: () => {},
        onSessionEnded: () => {},
        createSocket: FakeSocket.create,
    })
    return FakeSocket.instances[0] as FakeSocket
}

test("GIVEN a projects delta WHEN it deletes a project THEN every query of the workspace is invalidated", async () => {
    const socket = await connected()
    const invalidate = vi.spyOn(queryClient, "invalidateQueries")

    socket.receive({
        type: "delta",
        sync_id: 1,
        changes: [{ model: "projects", id: "p1", action: "D", data: null }],
    })
    await liveSync.waitFor(1)
    await flushed()

    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["workspaces", "acme"] })
})

test("GIVEN a projects delta WHEN it updates a project THEN nothing is invalidated", async () => {
    const socket = await connected()
    const invalidate = vi.spyOn(queryClient, "invalidateQueries")

    socket.receive({
        type: "delta",
        sync_id: 2,
        changes: [
            {
                model: "projects",
                id: "p1",
                action: "U",
                data: { project_id: "p1", key: "PAY", name: "Pay", hue: "blue" },
            },
        ],
    })
    await liveSync.waitFor(2)
    await flushed()

    expect(invalidate).not.toHaveBeenCalled()
})

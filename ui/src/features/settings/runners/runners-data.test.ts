import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { liveSync } from "@/lib/live"
import { FakeSocket } from "@/lib/live/fake-socket"
import { queryClient } from "@/lib/query-client"
import { createRunnerCollection, presenceByAgent, type RunnerData } from "./runners-data"

const runner = (runner_id: string, state: RunnerData["state"], labels: Record<string, string> = {}): RunnerData => ({
    runner_id,
    name: runner_id,
    agent_user_id: "agent-1",
    agent_name: "Builder",
    labels,
    agent_info: null,
    state,
    status_reason: null,
    status_changed_at: "2026-12-08T00:00:00Z",
})

beforeEach(() => {
    vi.stubGlobal("document", { hidden: false, cookie: "" })
    vi.stubGlobal("requestAnimationFrame", (callback: () => void) => setTimeout(callback, 0))
})
afterEach(() => {
    vi.unstubAllGlobals()
    queryClient.clear()
})

test.each([
    [["idle", "working", "disconnected"], "working"],
    [["starting", "idle"], "starting"],
    [["asking", "idle"], "asking"],
    [["disconnected"], "disconnected"],
] as const)("GIVEN runners %j THEN the agent reads %s", (states, expected) => {
    const presence = presenceByAgent(states.map((state, index) => runner(`r${index}`, state)))

    expect(presence.get("agent-1")?.state).toBe(expected)
})

test("GIVEN no runner THEN the agent has no presence", () => {
    expect(presenceByAgent([]).has("agent-1")).toBe(false)
})

test("GIVEN runners THEN labels are the distinct key=value pairs, sorted", () => {
    const presence = presenceByAgent([
        runner("r1", "idle", { os: "linux", host: "a" }),
        runner("r2", "idle", { os: "linux" }),
    ])

    expect(presence.get("agent-1")?.labels).toEqual(["host=a", "os=linux"])
})

test("GIVEN a runners delta THEN the agent state follows", async () => {
    FakeSocket.instances = []
    vi.stubGlobal(
        "fetch",
        vi.fn(async () => Response.json([runner("r1", "idle")])),
    )
    const collection = createRunnerCollection("acme", async () => null)
    liveSync.connect({
        slug: "acme",
        getToken: async () => null,
        onState: () => {},
        onSessionEnded: () => {},
        createSocket: FakeSocket.create,
    })
    const socket = FakeSocket.instances[0] as FakeSocket
    await collection.preload()
    await socket.open()
    socket.receive({ type: "hello", sync_id: 0 })

    socket.receive({
        type: "delta",
        sync_id: 1,
        changes: [{ model: "runners", id: "r1", action: "U", data: runner("r1", "asking") }],
    })
    await vi.waitFor(() => expect(presenceByAgent([...collection.values()]).get("agent-1")?.state).toBe("asking"))
})

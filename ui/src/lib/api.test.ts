import { afterEach, expect, test, vi } from "vitest"
import { ApiError, api, readCookie } from "./api"

afterEach(() => vi.unstubAllGlobals())

test("readCookie decodes the XSRF cookie value", () => {
    expect(readCookie("a=1; XSRF-TOKEN=ab%3D%3D; b=2", "XSRF-TOKEN")).toBe("ab==")
    expect(readCookie("a=1", "XSRF-TOKEN")).toBeUndefined()
})

test("a 422 becomes an ApiError with the first message per field", async () => {
    vi.stubGlobal("document", { cookie: "" })
    const body = { message: "Invalid", errors: { email: ["These credentials do not match.", "second"] } }
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify(body), { status: 422 }))

    const error = await api("POST", "/api/login", {}).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).fields).toEqual({ email: "These credentials do not match." })
})

test("writes send the XSRF header, reads do not", async () => {
    vi.stubGlobal("document", { cookie: "XSRF-TOKEN=t0k" })
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status: 204 }))
    vi.stubGlobal("fetch", fetchMock)

    await api("POST", "/api/logout")
    await api("GET", "/api/me")

    const [write, read] = fetchMock.mock.calls.map(
        ([, init]) => (init as RequestInit).headers as Record<string, string>,
    )
    expect(write?.["X-XSRF-TOKEN"]).toBe("t0k")
    expect(read?.["X-XSRF-TOKEN"]).toBeUndefined()
})

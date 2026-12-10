import { afterEach, expect, test, vi } from "vitest"
import { ApiError, api, NETWORK_ERROR_MESSAGE, readCookie } from "./api"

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

test("a 409 keeps its parsed body on the ApiError", async () => {
    vi.stubGlobal("document", { cookie: "" })
    const body = { message: "This page changed.", version: 5, body: "A" }
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify(body), { status: 409 }))

    const error = await api("PATCH", "/api/p", {}).catch((e: unknown) => e)

    expect((error as ApiError).body).toEqual(body)
})

test("the keepalive option reaches fetch", async () => {
    vi.stubGlobal("document", { cookie: "" })
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status: 204 }))
    vi.stubGlobal("fetch", fetchMock)

    await api("POST", "/api/discard", undefined, undefined, { keepalive: true })

    expect(fetchMock.mock.calls[0]?.[1].keepalive).toBe(true)
})

test("a network failure becomes a plain message", async () => {
    vi.stubGlobal("document", { cookie: "" })
    vi.stubGlobal("fetch", async () => {
        throw new TypeError("Failed to fetch")
    })

    await expect(api("GET", "/api/me")).rejects.toThrow(NETWORK_ERROR_MESSAGE)
})

test("a token refresh that fails offline reads as a network error", async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    const getToken = () => Promise.reject(new Error("Clerk: Network request failed while offline."))

    await expect(api("GET", "/api/me", undefined, getToken)).rejects.toThrow(NETWORK_ERROR_MESSAGE)
    expect(fetchMock).not.toHaveBeenCalled()
})

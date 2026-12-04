import { expect, test, vi } from "vitest"
import { homeRedirect, safeRedirect } from "./guards"

test("safeRedirect keeps on-site paths only", () => {
    vi.stubGlobal("location", { origin: "https://app.example" })

    expect(safeRedirect("/acme/inbox?tab=1#top")).toBe("/acme/inbox?tab=1#top")
    expect(safeRedirect("/\\evil.com")).toBeUndefined()
    expect(safeRedirect("//evil.com")).toBeUndefined()
    expect(safeRedirect("https://evil.com")).toBeUndefined()
    expect(safeRedirect("/.//evil.com")).toBeUndefined()
    expect(safeRedirect("/%2e//evil.com")).toBeUndefined()
    expect(safeRedirect("/x/..//evil.com")).toBeUndefined()
    expect(safeRedirect(undefined)).toBeUndefined()

    vi.unstubAllGlobals()
})

test("a user with no workspace goes to the name step", () => {
    const user = { user_id: "u", name: "A", email: "a@b.c", workspaces: [] }
    expect(homeRedirect(user).options.to).toBe("/new")
    const member = { ...user, workspaces: [{ workspace_id: "w", name: "Acme", slug: "acme", role: "owner" }] }
    expect(homeRedirect(member).options.params).toEqual({ workspace: "acme" })
})

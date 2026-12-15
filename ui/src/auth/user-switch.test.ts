import { expect, test } from "vitest"
import { userSwitched } from "./user-switch"

test("a different user or a sign-out is a switch", () => {
    expect(userSwitched("user_1", "user_2")).toBe(true)
    expect(userSwitched("user_1", null)).toBe(true)
    expect(userSwitched("user_1", undefined)).toBe(true)
})

test("the same user, or a first sign-in, is not a switch", () => {
    expect(userSwitched("user_1", "user_1")).toBe(false)
    expect(userSwitched(null, "user_1")).toBe(false)
    expect(userSwitched(null, null)).toBe(false)
})

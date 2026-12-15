import { expect, test } from "vitest"
import { closeOverlay, isOverlayRequestPending, openOverlay } from "./overlay-store"

test("a page-hosted create request blocks hotkeys until the page consumes it", () => {
    openOverlay("command")
    expect(isOverlayRequestPending()).toBe(false)

    openOverlay("createAgent")
    expect(isOverlayRequestPending()).toBe(true)

    closeOverlay()
    expect(isOverlayRequestPending()).toBe(false)
})

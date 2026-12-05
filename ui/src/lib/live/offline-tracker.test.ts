import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { createOfflineTracker } from "./offline-tracker"

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

test("GIVEN the socket cycles through states while down THEN offline shows once, 5 s after it first went down, until it opens", async () => {
    const onChange = vi.fn()
    const tracker = createOfflineTracker(onChange)
    tracker.reset()
    onChange.mockClear()

    tracker.update("connecting")
    await vi.advanceTimersByTimeAsync(3000)
    tracker.update("closed")
    await vi.advanceTimersByTimeAsync(1999)
    expect(onChange).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(onChange).toHaveBeenCalledExactlyOnceWith(true)

    tracker.update("connecting")
    await vi.advanceTimersByTimeAsync(10_000)
    expect(onChange).toHaveBeenCalledOnce()

    tracker.update("open")
    expect(onChange).toHaveBeenLastCalledWith(false)
})

test("GIVEN a stopped tracker THEN the pending timer never fires", async () => {
    const onChange = vi.fn()
    const tracker = createOfflineTracker(onChange)
    tracker.update("closed")
    tracker.stop()
    onChange.mockClear()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(onChange).not.toHaveBeenCalled()
})

test("GIVEN the socket is forbidden THEN offline never shows", async () => {
    const onChange = vi.fn()
    const tracker = createOfflineTracker(onChange)
    tracker.reset()
    onChange.mockClear()

    tracker.update("forbidden")
    await vi.advanceTimersByTimeAsync(60_000)
    expect(onChange).not.toHaveBeenCalledWith(true)
})

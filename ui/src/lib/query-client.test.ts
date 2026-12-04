import { expect, test, vi } from "vitest"
import { ApiError } from "./api"
import { queryClient, setOnSessionEnded } from "./query-client"

test("a 401 from any call runs the session-ended callback; other errors do not", async () => {
    const ended = vi.fn()
    setOnSessionEnded(ended)

    await queryClient
        .fetchQuery({ queryKey: ["server-error"], queryFn: () => Promise.reject(new ApiError(500, "x")) })
        .catch(() => {})
    expect(ended).not.toHaveBeenCalled()

    await queryClient
        .fetchQuery({ queryKey: ["expired"], queryFn: () => Promise.reject(new ApiError(401, "x")) })
        .catch(() => {})
    expect(ended).toHaveBeenCalledOnce()
})

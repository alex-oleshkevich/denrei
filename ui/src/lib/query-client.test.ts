import { expect, test, vi } from "vitest"
import { meQueryKey } from "@/auth/queries"
import { ApiError } from "./api"
import { queryClient } from "./query-client"

test("a 401 from any query marks /api/me stale", async () => {
    queryClient.setQueryData(meQueryKey, { user_id: "u" })
    vi.spyOn(console, "error").mockImplementation(() => {})

    await queryClient
        .fetchQuery({
            queryKey: ["projects"],
            queryFn: () => Promise.reject(new ApiError(401, "Unauthenticated")),
            retry: false,
        })
        .catch(() => {})

    expect(queryClient.getQueryState(meQueryKey)?.isInvalidated).toBe(true)
})

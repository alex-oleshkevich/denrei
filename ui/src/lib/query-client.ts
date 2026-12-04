import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query"
import { meQueryKey } from "@/auth/queries"
import { ApiError } from "./api"

const HTTP_UNAUTHORIZED = 401

/** A 401 means the session ended: mark /api/me stale so the next guard asks the server and goes to sign-in. */
function invalidateMeOnUnauthorized(error: Error) {
    if (error instanceof ApiError && error.status === HTTP_UNAUTHORIZED) {
        void queryClient.invalidateQueries({ queryKey: meQueryKey })
    }
}

export const queryClient = new QueryClient({
    queryCache: new QueryCache({ onError: invalidateMeOnUnauthorized }),
    mutationCache: new MutationCache({ onError: invalidateMeOnUnauthorized }),
})

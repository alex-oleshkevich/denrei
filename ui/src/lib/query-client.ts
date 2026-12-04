import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query"
import { meQueryKey } from "@/auth/queries"
import { ApiError } from "./api"

const HTTP_UNAUTHORIZED = 401

let onSessionEnded = () => {}

/** What to do once the session is known to have ended; `main.tsx` re-runs the route guards (the router imports this file). */
export function setOnSessionEnded(callback: () => void) {
    onSessionEnded = callback
}

/** A 401 means the session ended: mark /api/me stale and re-run the guards, which ask the server and go to sign-in. */
function invalidateMeOnUnauthorized(error: Error) {
    if (error instanceof ApiError && error.status === HTTP_UNAUTHORIZED) {
        void queryClient.invalidateQueries({ queryKey: meQueryKey })
        onSessionEnded()
    }
}

export const queryClient = new QueryClient({
    queryCache: new QueryCache({ onError: invalidateMeOnUnauthorized }),
    mutationCache: new MutationCache({ onError: invalidateMeOnUnauthorized }),
})

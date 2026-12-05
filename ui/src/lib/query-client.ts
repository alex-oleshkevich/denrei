import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query"
import { meQueryKey } from "@/auth/queries"
import { ApiError } from "./api"

const HTTP_UNAUTHORIZED = 401

let onSessionEnded = () => {}

export function setOnSessionEnded(callback: () => void) {
    onSessionEnded = callback
}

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

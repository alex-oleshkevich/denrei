import type { QueryClient } from "@tanstack/react-query"
import { clearCollectionCaches } from "@/lib/live"

export async function clearCachedData(queryClient: QueryClient) {
    await clearCollectionCaches()
    queryClient.clear()
    await globalThis.caches?.delete("denrei-data")
}

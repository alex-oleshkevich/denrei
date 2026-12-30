import type { QueryClient } from "@tanstack/react-query"
import { clearCollectionCaches } from "@/lib/live"

/** Unsaved text waits in local storage under this prefix, and leaves with the person who typed it. */
export const DRAFT_KEY_PREFIX = "denrei.draft."

export async function clearCachedData(queryClient: QueryClient) {
    await clearCollectionCaches()
    queryClient.clear()
    await globalThis.caches?.delete("denrei-data")
    for (const key of Object.keys(localStorage)) if (key.startsWith(DRAFT_KEY_PREFIX)) localStorage.removeItem(key)
}

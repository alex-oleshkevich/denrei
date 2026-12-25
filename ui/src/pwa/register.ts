import { queryClient } from "@/lib/query-client"

export function registerServiceWorker() {
    if (!("serviceWorker" in navigator)) return

    if (!navigator.serviceWorker.controller) {
        // The first visit loaded its data before the worker could keep a copy, so load it once more.
        navigator.serviceWorker.addEventListener("controllerchange", () => void queryClient.refetchQueries(), {
            once: true,
        })
    }
    void navigator.serviceWorker.register("/sw.js")
}

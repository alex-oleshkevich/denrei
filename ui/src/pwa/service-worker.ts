export {}

declare const self: ServiceWorkerGlobalScope
declare const __PRECACHE__: string[]
declare const __VERSION__: string

const MAX_DATA_ENTRIES = 300
const HTTP_OK = 200
const HTTP_UNAUTHORIZED = 401
const HTTP_NOT_FOUND = 404
const HTTP_GONE = 410
const BUILD_CACHE = `denrei-build-${__VERSION__}`

self.addEventListener("install", (event) => {
    event.waitUntil(caches.open(BUILD_CACHE).then((cache) => cache.addAll(["/", "/api/config", ...__PRECACHE__])))
})

// It takes over only after the last window of the old build closes, because that window still loads chunks of the old build.
self.addEventListener("activate", (event) => {
    event.waitUntil(activate())
})

self.addEventListener("fetch", (event) => {
    const { request } = event
    const { origin, pathname } = new URL(request.url)
    if (origin !== self.location.origin) return
    if (request.method !== "GET") {
        if (
            ["PATCH", "DELETE"].includes(request.method) &&
            /^\/api\/workspaces\/[^/]+\/pages\/[^/]+(\/forever)?$/.test(pathname)
        ) {
            event.respondWith(writePage(event, pathname.replace(/\/forever$/, "")))
        }
        return
    }

    if (pathname.startsWith("/vendor/app/")) event.respondWith(buildFile(request))
    else if (request.mode === "navigate") {
        if (!pathname.startsWith("/api/")) event.respondWith(page(event))
    } else if (pathname.startsWith("/api/")) event.respondWith(data(event, pathname))
})

async function activate() {
    const names = await caches.keys()
    const oldBuilds = names.filter((name) => name.startsWith("denrei-build-") && name !== BUILD_CACHE)
    await Promise.all(oldBuilds.map((name) => caches.delete(name)))

    await self.registration.navigationPreload?.enable()
    await self.clients.claim()
}

async function buildFile(request: Request) {
    const cache = await caches.open(BUILD_CACHE)
    const cached = await cache.match(request, { ignoreVary: true })
    if (cached) return cached

    const response = await fetch(request)
    if (response.status === HTTP_OK) await cache.put(request, response.clone())
    return response
}

async function page(event: FetchEvent) {
    try {
        const response: Response = (await event.preloadResponse) ?? (await fetch(event.request))
        // Only with a connection: an offline start still needs the oldest copies.
        event.waitUntil(trimData())
        return response
    } catch {
        const cache = await caches.open(BUILD_CACHE)
        return (await cache.match("/", { ignoreVary: true })) ?? Response.error()
    }
}

async function writePage(event: FetchEvent, path: string) {
    const cache = await caches.open("denrei-data")
    const response = await fetch(event.request)
    if (response.ok && event.request.method === "DELETE") {
        event.waitUntil(cache.delete(path, { ignoreSearch: true, ignoreVary: true }))
    } else if (isStorable(response)) {
        event.waitUntil(cache.put(path, response.clone()))
    }
    return response
}

async function data(event: FetchEvent, pathname: string) {
    // Opened before the request: a sign-out in the meantime deletes this cache, and a late answer goes with it.
    // The configuration is the same for everyone, so it outlives the session.
    const cache = await caches.open(pathname === "/api/config" ? BUILD_CACHE : "denrei-data")
    try {
        const response = await fetch(event.request)
        const sessionEnded = response.status === HTTP_UNAUTHORIZED && pathname === "/api/me"
        if (sessionEnded) await caches.delete("denrei-data")
        else if (response.status === HTTP_NOT_FOUND || response.status === HTTP_GONE)
            event.waitUntil(cache.delete(event.request, { ignoreSearch: true, ignoreVary: true }))
        else if (isStorable(response)) event.waitUntil(cache.put(event.request, response.clone()))
        return response
    } catch {
        const copy = await cache.match(event.request, { ignoreVary: true })
        if (!copy) return Response.error()

        const headers = new Headers(copy.headers)
        headers.set("x-offline-copy", "true")
        return new Response(copy.body, { headers })
    }
}

function isStorable(response: Response) {
    return (
        response.status === HTTP_OK &&
        response.headers.get("content-type")?.startsWith("application/json") === true &&
        !response.headers.get("cache-control")?.includes("no-store")
    )
}

async function trimData() {
    const cache = await caches.open("denrei-data")
    const requests = await cache.keys()
    await Promise.all(requests.slice(0, -MAX_DATA_ENTRIES).map((request) => cache.delete(request)))
}

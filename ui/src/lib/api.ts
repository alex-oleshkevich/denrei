import { ApiError } from "@denrei/kit/lib/api-error"

/** The server's validation messages are text from outside: show them, but cap their length. */
const MAX_MESSAGE_LENGTH = 300
const HTTP_TOO_MANY_REQUESTS = 429
/** From here on the answer is of a proxy, not of the server. */
const HTTP_BAD_GATEWAY = 502
const SECONDS_PER_MINUTE = 60
export const NETWORK_ERROR_MESSAGE = "Could not reach the server. Check your connection and try again."
const XSRF_COOKIE = "XSRF-TOKEN"
const XSRF_HEADER = "X-XSRF-TOKEN"

export { ApiError }

export type TokenGetter = () => Promise<string | null>

export function readCookie(cookies: string, name: string): string | undefined {
    const pair = cookies.split("; ").find((entry) => entry.startsWith(`${name}=`))
    return pair && decodeURIComponent(pair.slice(name.length + 1))
}

type ErrorBody = { message?: string; errors?: Record<string, string[]> }

function tooManyMessage(retryAfter: string | null): string {
    const seconds = Number(retryAfter)
    if (!Number.isInteger(seconds) || seconds <= 0) return "Too many attempts. Try again later."
    const [count, unit] =
        seconds < SECONDS_PER_MINUTE ? [seconds, "second"] : [Math.ceil(seconds / SECONDS_PER_MINUTE), "minute"]
    return `Too many attempts. Try again in ${count} ${unit}${count === 1 ? "" : "s"}.`
}

function toApiError({ status, headers }: Response, body: ErrorBody | null): ApiError {
    const fields = Object.fromEntries(
        Object.entries(body?.errors ?? {}).flatMap(([name, messages]) =>
            messages[0] ? [[name, messages[0].slice(0, MAX_MESSAGE_LENGTH)]] : [],
        ),
    )
    return new ApiError(
        status,
        status === HTTP_TOO_MANY_REQUESTS
            ? tooManyMessage(headers.get("Retry-After"))
            : (body?.message ?? `Request failed (${status})`).slice(0, MAX_MESSAGE_LENGTH),
        fields,
        body,
    )
}

let hasReachedServer = false

/** False while every answer so far was a copy of the service worker. */
export const isOnlineStart = () => hasReachedServer

export type ApiMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE"

export type ApiOptions = { keepalive?: boolean; networkOnly?: boolean }

export async function api<T>(
    method: ApiMethod,
    path: string,
    body?: unknown,
    getToken?: TokenGetter,
    options?: ApiOptions,
): Promise<T> {
    const headers: Record<string, string> = { Accept: "application/json" }
    if (body !== undefined) headers["Content-Type"] = "application/json"
    if (method !== "GET") {
        const xsrf = readCookie(document.cookie, XSRF_COOKIE)
        if (xsrf) headers[XSRF_HEADER] = xsrf
    }
    const token = await getToken?.().catch((cause: unknown) => {
        throw new Error(NETWORK_ERROR_MESSAGE, { cause })
    })
    if (token) headers.Authorization = `Bearer ${token}`

    const response = await fetch(path, {
        method,
        headers,
        credentials: "same-origin",
        cache: options?.networkOnly ? "no-store" : undefined,
        keepalive: options?.keepalive,
        body: body === undefined ? undefined : JSON.stringify(body),
    }).catch((cause: unknown) => {
        throw new Error(NETWORK_ERROR_MESSAGE, { cause })
    })
    // A window that was online has newer data on the screen than the service worker, so only an offline start may use its copies.
    const isOfflineCopy = response.headers.has("x-offline-copy")
    if (isOfflineCopy && (hasReachedServer || options?.networkOnly)) throw new Error(NETWORK_ERROR_MESSAGE)
    hasReachedServer ||= !isOfflineCopy

    if (!response.ok) throw toApiError(response, await response.json().catch(() => null))
    return response.status === 204 ? (undefined as T) : response.json()
}

/** The server refused the request. After any other failure it may have done what was asked. */
export const isRefusal = (error: unknown) => error instanceof ApiError && error.status < HTTP_BAD_GATEWAY

/** The message for `field`, or for the first field with one when `field` is left out. */
export function apiErrorMessage(error: unknown, field?: string): string {
    if (!(error instanceof ApiError)) return "Could not reach the server. Try again."
    return (field ? error.fields[field] : Object.values(error.fields)[0]) ?? error.message
}

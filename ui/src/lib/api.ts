/** The server's validation messages are text from outside: show them, but cap their length. */
const MAX_MESSAGE_LENGTH = 300
const XSRF_COOKIE = "XSRF-TOKEN"
const XSRF_HEADER = "X-XSRF-TOKEN"

/** A non-2xx answer. A 422 carries the first message per field in `fields`, keyed by input name. */
export class ApiError extends Error {
    constructor(
        readonly status: number,
        message: string,
        readonly fields: Record<string, string> = {},
    ) {
        super(message)
    }
}

/** Clerk mode proves identity with a bearer token; the other modes use the session cookie and answer `null`. */
export type TokenGetter = () => Promise<string | null>

/** The decoded value of one cookie in a `document.cookie` string. */
export function readCookie(cookies: string, name: string): string | undefined {
    const pair = cookies.split("; ").find((entry) => entry.startsWith(`${name}=`))
    return pair && decodeURIComponent(pair.slice(name.length + 1))
}

type ErrorBody = { message?: string; errors?: Record<string, string[]> }

function toApiError(status: number, body: ErrorBody | null): ApiError {
    const fields = Object.fromEntries(
        Object.entries(body?.errors ?? {}).flatMap(([name, messages]) =>
            messages[0] ? [[name, messages[0].slice(0, MAX_MESSAGE_LENGTH)]] : [],
        ),
    )
    return new ApiError(status, (body?.message ?? `Request failed (${status})`).slice(0, MAX_MESSAGE_LENGTH), fields)
}

/** JSON request to the same origin. Every write echoes the XSRF cookie, which the server checks (CSRF). */
export async function api<T>(method: "GET" | "POST", path: string, body?: unknown, getToken?: TokenGetter): Promise<T> {
    const headers: Record<string, string> = { Accept: "application/json" }
    if (body !== undefined) headers["Content-Type"] = "application/json"
    if (method !== "GET") {
        const xsrf = readCookie(document.cookie, XSRF_COOKIE)
        if (xsrf) headers[XSRF_HEADER] = xsrf
    }
    const token = await getToken?.()
    if (token) headers.Authorization = `Bearer ${token}`

    const response = await fetch(path, {
        method,
        headers,
        credentials: "same-origin",
        body: body === undefined ? undefined : JSON.stringify(body),
    })
    if (!response.ok) throw toApiError(response.status, await response.json().catch(() => null))
    return response.status === 204 ? (undefined as T) : response.json()
}

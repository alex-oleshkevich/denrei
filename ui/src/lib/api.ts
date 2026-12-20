import { ApiError } from "@denrei/kit/lib/api-error"

/** The server's validation messages are text from outside: show them, but cap their length. */
const MAX_MESSAGE_LENGTH = 300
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

function toApiError(status: number, body: ErrorBody | null): ApiError {
    const fields = Object.fromEntries(
        Object.entries(body?.errors ?? {}).flatMap(([name, messages]) =>
            messages[0] ? [[name, messages[0].slice(0, MAX_MESSAGE_LENGTH)]] : [],
        ),
    )
    return new ApiError(
        status,
        (body?.message ?? `Request failed (${status})`).slice(0, MAX_MESSAGE_LENGTH),
        fields,
        body,
    )
}

export type ApiMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE"

export type ApiOptions = { keepalive?: boolean }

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
        keepalive: options?.keepalive,
        body: body === undefined ? undefined : JSON.stringify(body),
    }).catch((cause: unknown) => {
        throw new Error(NETWORK_ERROR_MESSAGE, { cause })
    })
    if (!response.ok) throw toApiError(response.status, await response.json().catch(() => null))
    return response.status === 204 ? (undefined as T) : response.json()
}

// Without a field, the first field error stands for the whole failure.
export function apiErrorMessage(error: unknown, field?: string): string {
    if (!(error instanceof ApiError)) return "Could not reach the server. Try again."
    const fieldMessage = field === undefined ? Object.values(error.fields)[0] : error.fields[field]
    return fieldMessage ?? error.message
}

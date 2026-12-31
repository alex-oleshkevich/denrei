import type { QueryClient } from "@tanstack/react-query"
import { redirect } from "@tanstack/react-router"
import { ApiError } from "@/lib/api"
import { assistantStore, CLOSED_ASSISTANT } from "@/lib/assistant-store"
import type { AuthAdapter } from "./adapter"
import { type AppConfig, type CurrentUser, configQuery, meQuery, meQueryKey } from "./queries"

export type GuardContext = { queryClient: QueryClient; auth: AuthAdapter }

/** A `?redirect=` value is only followed when it is a path on this site; anything else could send users away. */
export function safeRedirect(value: unknown): string | undefined {
    if (typeof value !== "string" || !URL.canParse(value, location.origin)) return undefined
    // The URL parser reads `/\evil.com` and `//evil.com` as another host, so the origin check catches them.
    const url = new URL(value, location.origin)
    if (url.origin !== location.origin) return undefined
    // `/.//evil.com` normalizes to `//evil.com`, which a later navigation would read as another host.
    return url.pathname.startsWith("//") ? undefined : url.pathname + url.search + url.hash
}

export function homeRedirect(user: CurrentUser) {
    const first = user.workspaces[0]
    return first ? redirect({ to: "/$workspace/", params: { workspace: first.slug } }) : redirect({ to: "/new" })
}

const HTTP_FORBIDDEN = 403

/** Why the server refused a session, as the `?refused=` code of /sign-in; the code, not text, so a link cannot write the message. */
export type RefusalReason = "closed" | "rejected"

export const REFUSAL_MESSAGES: Record<RefusalReason, string> = {
    closed: "Sign-up is closed.",
    rejected: "The server did not accept your session. Sign in again.",
}

/** Ending a refused session once and caching "no user" stops /api/me and /sign-in from sending the user back and forth. */
async function refuse({ queryClient, auth }: GuardContext, reason: RefusalReason): Promise<never> {
    // The session may already be gone; sign-in is the destination either way.
    await auth.signOut().catch(() => undefined)
    queryClient.setQueryData(meQueryKey, null)
    throw redirect({ to: "/sign-in", search: { refused: reason } })
}

async function currentUser(context: GuardContext): Promise<CurrentUser | null> {
    const { queryClient, auth } = context
    try {
        const cachedAt = queryClient.getQueryState(meQueryKey)?.dataUpdatedAt
        const user = await queryClient.fetchQuery(meQuery(auth.getToken))
        // A 401 to a request that carried a token is a refused session; the "no user" that `refuse` caches must not be judged again.
        const asked = queryClient.getQueryState(meQueryKey)?.dataUpdatedAt !== cachedAt
        if (!user && asked && (await auth.getToken())) return await refuse(context, "rejected")
        return user
    } catch (error) {
        if (error instanceof ApiError && error.status === HTTP_FORBIDDEN) return await refuse(context, "closed")
        // Offline, the window keeps its user: this guard runs again on every tab focus.
        const knownUser = queryClient.getQueryData<CurrentUser>(meQueryKey)
        if (knownUser && !(error instanceof ApiError)) return knownUser
        throw error
    }
}

export async function requireUser(context: GuardContext, href: string): Promise<CurrentUser> {
    const user = await currentUser(context)
    if (!user) {
        const target = safeRedirect(href)
        throw redirect({ to: "/sign-in", search: { redirect: target === "/" ? undefined : target } })
    }
    return user
}

export async function requireGuest(context: GuardContext, config: AppConfig, redirectTo?: string) {
    const target = safeRedirect(redirectTo)
    const signedIn = config.auth_mode === "none" || (await currentUser(context))
    if (signedIn) throw target ? redirect({ href: target }) : redirect({ to: "/" })
    // A session can also end without a sign-out, and the next person signs in from here.
    assistantStore.set(CLOSED_ASSISTANT)
}

export const loadConfig = (queryClient: QueryClient) => queryClient.ensureQueryData(configQuery)

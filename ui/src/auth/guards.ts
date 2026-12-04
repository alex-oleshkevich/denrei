import type { QueryClient } from "@tanstack/react-query"
import { redirect } from "@tanstack/react-router"
import type { AuthAdapter } from "./adapter"
import { type AppConfig, type CurrentUser, configQuery, meQuery } from "./queries"

/** What the guards need from the router context. */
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

/** Where `/` goes: the user's first workspace, or the name step when the account has none. */
export function homeRedirect(user: CurrentUser) {
    const first = user.workspaces[0]
    return first ? redirect({ to: "/$workspace", params: { workspace: first.slug } }) : redirect({ to: "/new" })
}

/** The cached /api/me while it is fresh; once stale (or invalidated by a 401), the server is asked again. */
const currentUser = ({ queryClient, auth }: GuardContext) => queryClient.fetchQuery(meQuery(auth.getToken))

/** For a page that needs a session: without one, go to sign-in and come back afterwards (`/` needs no way back). */
export async function requireUser(context: GuardContext, href: string): Promise<CurrentUser> {
    const user = await currentUser(context)
    if (!user) {
        const target = safeRedirect(href)
        throw redirect({ to: "/sign-in", search: { redirect: target === "/" ? undefined : target } })
    }
    return user
}

/** For sign-in, sign-up and the password pages: none mode has no such pages and a signed-in user has no need. */
export async function requireGuest(context: GuardContext, config: AppConfig) {
    if (config.auth_mode === "none") throw redirect({ to: "/" })
    if (await currentUser(context)) throw redirect({ to: "/" })
}

export const loadConfig = (queryClient: QueryClient) => queryClient.ensureQueryData(configQuery)

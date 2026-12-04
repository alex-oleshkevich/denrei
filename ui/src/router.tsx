import { createRouter, type ErrorComponentProps, Link, useMatch, useParams, useRouter } from "@tanstack/react-router"
import { sessionAdapter } from "@/auth/adapter"
import { ErrorState, NotFoundState } from "@/components/app/route-states"
import { queryClient } from "@/lib/query-client"
import { routeTree } from "./routeTree.gen"

/** Layout route that renders the app shell (sidebar + content panel). */
const SHELL_ROUTE = "/$workspace"

// A loose `useMatch` (strict: false) types `routeId` as `undefined`; at runtime it is the matched route's id (or the
// match is absent). These take the id as `string | undefined` so both cases are handled without a cast.
const isShellDescendant = (routeId: string | undefined) => routeId?.startsWith(`${SHELL_ROUTE}/`) ?? false
const isInShell = (routeId: string | undefined) => routeId === SHELL_ROUTE || isShellDescendant(routeId)

/** The fallbacks' "Go to inbox" link: the current workspace's inbox, or `/` (which finds one) outside a workspace. */
function useInboxLink() {
    const { workspace } = useParams({ strict: false })
    return workspace ? <Link to="/$workspace/inbox" params={{ workspace }} /> : <Link to="/" />
}

// Unknown URLs inside the shell resolve to the shell route's Outlet (fuzzy not-found mode), whose match is current
// here, so the sidebar stays. A `notFoundComponent` on the root route would win that lookup and drop the shell;
// keep it a router default.
export function RouteNotFound() {
    // No current match (undefined) means outside the shell.
    const inShell = useMatch({ strict: false, select: ({ routeId }) => isInShell(routeId) })
    const home = useInboxLink()
    return <NotFoundState fullScreen={!inShell} home={home} />
}

export function RouteError({ error, reset }: ErrorComponentProps) {
    // The current match is the route whose boundary caught the error. An error in the shell route itself replaces
    // the shell; only its descendants render inside the panel.
    const inShell = useMatch({ strict: false, select: ({ routeId }) => isShellDescendant(routeId) })
    const home = useInboxLink()
    const router = useRouter()
    const reload = () => {
        reset()
        void router.invalidate()
    }
    return (
        <ErrorState
            fullScreen={!inShell}
            message={error instanceof Error ? error.message || error.name : String(error)}
            onReload={reload}
            home={home}
        />
    )
}

export const router = createRouter({
    routeTree,
    // `auth` is replaced by the mode's adapter once /api/config is known (see main.tsx).
    context: { queryClient, auth: sessionAdapter },
    defaultPreload: "intent",
    defaultErrorComponent: RouteError,
    defaultNotFoundComponent: RouteNotFound,
})

declare module "@tanstack/react-router" {
    interface Register {
        router: typeof router
    }
}

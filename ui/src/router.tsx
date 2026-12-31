import { ErrorState, NotFoundState } from "@denrei/kit/components/app/route-states"
import { createRouter, type ErrorComponentProps, Link, useMatch, useParams, useRouter } from "@tanstack/react-router"
import { sessionAdapter } from "@/auth/adapter"
import { ShellHeader, useHasPanel } from "@/layouts/PanelLayout"
import { queryClient } from "@/lib/query-client"
import { routeTree } from "./routeTree.gen"

const SHELL_ROUTE = "/$workspace"

const isShellDescendant = (routeId: string | undefined) => routeId?.startsWith(`${SHELL_ROUTE}/`) ?? false
const isInShell = (routeId: string | undefined) => routeId === SHELL_ROUTE || isShellDescendant(routeId)

function useOverviewLink() {
    const { workspace } = useParams({ strict: false })
    return workspace ? <Link to="/$workspace/" params={{ workspace }} /> : <Link to="/" />
}

// A `notFoundComponent` on the root route would win the not-found lookup and drop the shell, so keep it a router default.
export function RouteNotFound() {
    const inShell = useMatch({ strict: false, select: ({ routeId }) => isInShell(routeId) })
    const hasPanel = useHasPanel()
    const home = useOverviewLink()
    return (
        <>
            {hasPanel && <ShellHeader crumbs={[{ label: "Page not found" }]} />}
            <NotFoundState fullScreen={!inShell} home={home} />
        </>
    )
}

export function RouteError({ error, reset }: ErrorComponentProps) {
    // An error in the shell route itself replaces the shell; only its descendants render inside the panel.
    const inShell = useMatch({ strict: false, select: ({ routeId }) => isShellDescendant(routeId) })
    const hasPanel = useHasPanel()
    const home = useOverviewLink()
    const router = useRouter()
    const reload = () => {
        reset()
        void router.invalidate()
    }
    return (
        <>
            {hasPanel && <ShellHeader crumbs={[{ label: "Something went wrong" }]} />}
            <ErrorState
                fullScreen={!inShell}
                message={error instanceof Error ? error.message || error.name : String(error)}
                onReload={reload}
                home={home}
            />
        </>
    )
}

export const router = createRouter({
    routeTree,
    context: { queryClient, auth: sessionAdapter },
    defaultPreload: "intent",
    // The home of a workspace is `/acme/`: an installed app covers only the addresses that start with it.
    trailingSlash: "preserve",
    defaultErrorComponent: RouteError,
    defaultNotFoundComponent: RouteNotFound,
})

declare module "@tanstack/react-router" {
    interface Register {
        router: typeof router
    }
}

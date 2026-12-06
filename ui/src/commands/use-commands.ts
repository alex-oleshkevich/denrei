import { useTheme } from "@denrei/kit/theme"
import { useNavigate, useParams, useRouteContext, useRouter } from "@tanstack/react-router"
import { useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react"
import { useSignOut } from "@/auth/mutations"
import type { Command, CommandContext, CommandEnv, CommandRunContext } from "./registry"

type ContextRef = { current: CommandContext }

const mountedPages = new Set<ContextRef>()
const pageListeners = new Set<() => void>()
let mountedPagesVersion = 0

function trackPage(page: ContextRef, isMounted: boolean) {
    if (isMounted) mountedPages.add(page)
    else mountedPages.delete(page)
    mountedPagesVersion++
    for (const listener of pageListeners) listener()
}

export function useMountedPagesVersion() {
    return useSyncExternalStore(
        (listener) => {
            pageListeners.add(listener)
            return () => pageListeners.delete(listener)
        },
        () => mountedPagesVersion,
    )
}

export function usePageCommandContext(ctx: CommandContext) {
    const ref = useRef(ctx)
    useLayoutEffect(() => {
        ref.current = ctx
    })
    useEffect(() => {
        trackPage(ref, true)
        return () => trackPage(ref, false)
    }, [])
}

export function useCommandEnv(): CommandEnv {
    const navigate = useNavigate()
    const router = useRouter()
    const { workspace } = useParams({ strict: false })
    const { config } = useRouteContext({ from: "__root__" })
    const { resolvedTheme, setTheme } = useTheme()
    const { mutate: signOut } = useSignOut()
    const canSignOut = config.auth_mode !== "none"

    return useMemo(
        () => ({
            navigate,
            workspace,
            toggleTheme: () => setTheme(resolvedTheme === "dark" ? "light" : "dark"),
            signOut: canSignOut
                ? () => signOut(undefined, { onSuccess: () => router.navigate({ to: "/" }) })
                : undefined,
        }),
        [navigate, router, workspace, resolvedTheme, setTheme, canSignOut, signOut],
    )
}

function withMountedPages(env: CommandEnv): CommandRunContext {
    return Object.assign({}, ...[...mountedPages].map((page) => page.current), env)
}

export function isCommandAvailable(command: Command, env: CommandEnv): boolean {
    const ctx = withMountedPages(env)
    const isPageMounted = command.scope === "global" || ctx[command.scope] !== undefined
    return isPageMounted && (command.when?.(ctx) ?? true)
}

export function runCommand(command: Command, env: CommandEnv) {
    if (isCommandAvailable(command, env)) command.run(withMountedPages(env) as Required<CommandRunContext>)
}

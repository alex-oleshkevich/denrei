import type { RowMenuAction } from "@denrei/kit/components/app/row-menu"
import { MOBILE_QUERY } from "@denrei/kit/hooks/use-is-mobile"
import { useTheme } from "@denrei/kit/theme"
import { useNavigate, useParams, useRouteContext, useRouter } from "@tanstack/react-router"
import {
    createContext,
    createElement,
    useContext,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useSyncExternalStore,
} from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { useSignOut } from "@/auth/mutations"
import { useEmailOnAgentStop } from "@/auth/queries"
import { useInstallApp } from "@/pwa/install"
import { HotkeyHint } from "./HotkeyHint"
import {
    type Command,
    type CommandContext,
    type CommandEnv,
    type CommandRunContext,
    type CommandScope,
    commands,
} from "./registry"

const SCOPE_RANK: Record<CommandScope, number> = {
    issue: 0,
    criterion: 0,
    page: 0,
    assistant: 0,
    workArea: 0,
    epic: 0,
    loop: 0,
    plan: 0,
    newPlan: 0,
    planChat: 0,
    planReply: 0,
    planChange: 0,
    planRound: 0,
    planItem: 0,
    planCriterion: 0,
    planScratchpad: 0,
    planBoard: 0,
    planPlay: 0,
    planDesign: 0,
    mockup: 0,
    mockupComment: 0,
    planFact: 0,
    planReferences: 0,
    release: 0,
    environment: 0,
    session: 0,
    sessionQuestion: 0,
    sessionSend: 0,
    sessionEdit: 0,
    waitingMessage: 0,
    mcpServer: 0,
    secretEntry: 0,
    secretAccess: 0,
    webhook: 0,
    webhookDelivery: 0,
    issueList: 1,
    shell: 1,
    loops: 1,
    loopList: 1,
    planList: 1,
    mockupsPage: 1,
    pages: 1,
    members: 1,
    agents: 1,
    projects: 1,
    projectSettings: 1,
    epics: 1,
    environments: 1,
    app: 0,
    label: 0,
    labels: 1,
    overview: 1,
    releaseStatuses: 1,
    deliveryStatuses: 1,
    github: 1,
    codeHost: 0,
    mcpServers: 1,
    global: 3,
}

type ContextRef = { current: CommandContext }

const mountedPages = new Set<ContextRef>()
const mountedShells = new Set<ContextRef>()
const pageListeners = new Set<() => void>()

function notifyPages() {
    for (const listener of pageListeners) listener()
}

function subscribeToPages(listener: () => void) {
    pageListeners.add(listener)
    return () => pageListeners.delete(listener)
}

function trackPage(page: ContextRef, isMounted: boolean, mounted: Set<ContextRef>) {
    if (isMounted) mounted.add(page)
    else mounted.delete(page)
    notifyPages()
}

export function useBoundCommandIds(env: CommandEnv) {
    return useSyncExternalStore(subscribeToPages, () =>
        boundCommands(getCommandContext(env))
            .map(({ id }) => id)
            .join(),
    )
}

export const CommandsEnabled = createContext(true)

export function usePageCommandContext(ctx: CommandContext, layer: "screen" | "shell" = "screen") {
    const enabled = useContext(CommandsEnabled)
    const ref = useRef(ctx)
    useLayoutEffect(() => {
        ref.current = ctx
        notifyPages()
    })
    useEffect(() => {
        if (!enabled) return
        const mounted = layer === "shell" ? mountedShells : mountedPages
        trackPage(ref, true, mounted)
        return () => trackPage(ref, false, mounted)
    }, [layer, enabled])
}

export function useCommandEnv(): CommandEnv {
    const navigate = useNavigate()
    const router = useRouter()
    const { workspace, key } = useParams({ strict: false })
    const { config } = useRouteContext({ from: "__root__" })
    const { resolvedTheme, setTheme } = useTheme()
    const { mutate: signOut } = useSignOut()
    const installApp = useInstallApp()
    const emailOnAgentStop = useEmailOnAgentStop(useAuthAdapter().getToken)
    const canSignOut = config.auth_mode !== "none"
    const projectKey = key?.split("-")[0]?.toUpperCase()

    return useMemo(
        () => ({
            navigate,
            workspace,
            projectKey,
            toggleTheme: () => setTheme(resolvedTheme === "dark" ? "light" : "dark"),
            installApp,
            signOut: canSignOut
                ? () => signOut(undefined, { onSuccess: () => router.navigate({ to: "/" }) })
                : undefined,
            emailOnAgentStop,
        }),
        [
            navigate,
            router,
            workspace,
            projectKey,
            resolvedTheme,
            setTheme,
            installApp,
            canSignOut,
            signOut,
            emailOnAgentStop,
        ],
    )
}

export function getCommandContext(env: CommandEnv): CommandRunContext {
    return Object.assign(
        {},
        ...[...mountedShells].map((shell) => shell.current),
        ...[...mountedPages].map((page) => page.current),
        env,
    )
}

export function isCommandAvailable(command: Command, ctx: CommandRunContext): boolean {
    const isPageMounted = command.scope === "global" || ctx[command.scope] !== undefined
    return isPageMounted && (command.when?.(ctx) ?? true)
}

export function useIsCommandAvailable(commandId: string | undefined): boolean {
    const env = useCommandEnv()
    return useSyncExternalStore(subscribeToPages, () => {
        const command = commands.find(({ id }) => id === commandId)
        return command !== undefined && isCommandAvailable(command, getCommandContext(env))
    })
}

export function boundCommands(ctx: CommandRunContext): Command[] {
    const winners = new Map<string, Command>()
    for (const command of commands) {
        if (!command.hotkey || !isCommandAvailable(command, ctx) || command.hotkeyWhen?.(ctx) === false) continue
        const current = winners.get(String(command.hotkey))
        if (!current || SCOPE_RANK[command.scope] < SCOPE_RANK[current.scope])
            winners.set(String(command.hotkey), command)
    }
    return [...winners.values()].sort((a, b) => SCOPE_RANK[a.scope] - SCOPE_RANK[b.scope])
}

export function runCommand(command: Command, env: CommandEnv) {
    const ctx = getCommandContext(env)
    if (isCommandAvailable(command, ctx)) command.run(ctx as Required<CommandRunContext>)
}

export function commandActions(ids: readonly string[], ctx: CommandContext & Partial<CommandEnv>): RowMenuAction[] {
    const runContext = ctx as Required<CommandRunContext>
    const actions: RowMenuAction[] = []
    const isPhone = window.matchMedia(MOBILE_QUERY).matches
    let startsGroup = false
    for (const id of ids) {
        const command = commands.find((candidate) => candidate.id === id)
        if (!command || (isPhone && command.hiddenOnPhone)) continue
        startsGroup ||= command.startsGroup === true
        if (!isCommandAvailable(command, runContext)) continue
        if (startsGroup && actions.length > 0) actions.push({ type: "separator", id: `${command.id}-separator` })
        startsGroup = false
        actions.push({
            id: command.id,
            label: command.title,
            destructive: command.destructive,
            checked: command.checked?.(runContext),
            movesFocus: command.movesFocus ?? command.title.endsWith("…"),
            shortcut:
                command.hotkey &&
                command.hotkeyWhen?.(runContext) !== false &&
                createElement(HotkeyHint, { hotkey: command.hotkey }),
            onSelect: () => command.run(runContext),
        })
    }
    return actions
}

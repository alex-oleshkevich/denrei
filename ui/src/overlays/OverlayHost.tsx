import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
    boundCommands,
    type Command,
    type CommandScope,
    closeOverlay,
    commands,
    getCommandContext,
    isCommandAvailable,
    type OverlayName,
    openOverlay,
    runCommand,
    subjectLabel,
    useActiveOverlay,
    useCommandEnv,
    useCommandHotkeys,
} from "@/commands"
import { CommandMenu } from "./CommandMenu"
import { type PaletteLink, placeItems, resourceItems, useWorkspaceSearch } from "./palette-items"
import { ShortcutSheet } from "./ShortcutSheet"

const PALETTE_MOUNT_DELAY_MS = 500
const NO_ITEMS: PaletteLink[] = []
const SUBJECT_SCOPES: readonly CommandScope[] = [
    "epic",
    "release",
    "environment",
    "page",
    "issue",
    "loop",
    "planItem",
    "planFact",
    "mockup",
    "planBoard",
    "planDesign",
    "plan",
    "sessionQuestion",
    "session",
    "mcpServer",
    "app",
    "label",
]

const subjectRank = (scope: CommandScope) => {
    const index = SUBJECT_SCOPES.indexOf(scope)
    return index === -1 ? SUBJECT_SCOPES.length : index
}

type PaletteItem = Command | PaletteLink

const setOpen = (name: OverlayName) => (open: boolean) => (open ? openOverlay(name) : closeOverlay())
const setCommandMenuOpen = setOpen("command")
const setShortcutSheetOpen = setOpen("shortcuts")

function useSameIds<T extends { id: string }>(list: T[]) {
    const previous = useRef(list)
    if (list.length !== previous.current.length || list.some((item, index) => item.id !== previous.current[index]?.id))
        previous.current = list
    return previous.current
}

export function OverlayHost() {
    const env = useCommandEnv()
    const isMobile = useIsMobile()
    const active = useActiveOverlay()
    useCommandHotkeys(env)

    const [isPaletteMounted, setIsPaletteMounted] = useState(false)
    useEffect(() => {
        const timer = setTimeout(() => startTransition(() => setIsPaletteMounted(true)), PALETTE_MOUNT_DELAY_MS)
        return () => clearTimeout(timer)
    }, [])

    const available = useSameIds(commands.filter((command) => isCommandAvailable(command, getCommandContext(env))))
    const bound = useSameIds(boundCommands(getCommandContext(env)))
    const paletteCommands = useMemo(
        () =>
            available
                .filter((command) => command.id !== "open-command-menu" && !(isMobile && command.hiddenOnPhone))
                .map((command) => (bound.includes(command) ? command : { ...command, hotkey: undefined }))
                .sort((a, b) => subjectRank(a.scope) - subjectRank(b.scope)),
        [available, bound, isMobile],
    )
    const shortcuts = useMemo(
        () => bound.flatMap(({ id, title, section, hotkey }) => (hotkey ? [{ id, title, section, hotkey }] : [])),
        [bound],
    )
    const [query, setQuery] = useState("")
    if (active !== "command" && query !== "") setQuery("")
    const { results, status } = useWorkspaceSearch(env.workspace, query, env.projectKey)
    const projects = getCommandContext(env).projects?.list
    const workspaces = getCommandContext(env).shell?.workspaces
    const subject = subjectLabel(getCommandContext(env))
    const places = useMemo(
        () => (env.workspace ? placeItems(projects ?? [], workspaces ?? [], env.workspace, env.navigate) : NO_ITEMS),
        [projects, workspaces, env.workspace, env.navigate],
    )
    const resources = useMemo(
        () => (results && env.workspace ? resourceItems(results, env.workspace, env.navigate) : NO_ITEMS),
        [results, env.workspace, env.navigate],
    )
    const selectItem = useCallback(
        (item: PaletteItem) => {
            closeOverlay()
            if ("run" in item) runCommand(item, env)
            else item.open()
        },
        [env],
    )

    return (
        <>
            {(isPaletteMounted || active === "command") && (
                <CommandMenu<PaletteItem>
                    open={active === "command"}
                    subject={subject}
                    onOpenChange={setCommandMenuOpen}
                    commands={paletteCommands}
                    places={places}
                    resources={resources}
                    searchStatus={status}
                    onQueryChange={setQuery}
                    onSelect={selectItem}
                />
            )}
            <ShortcutSheet open={active === "shortcuts"} onOpenChange={setShortcutSheetOpen} shortcuts={shortcuts} />
        </>
    )
}

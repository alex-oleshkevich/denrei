import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
    type CommandScope,
    closeOverlay,
    commands,
    getCommandContext,
    isCommandAvailable,
    type OverlayName,
    openOverlay,
    runCommand,
    useActiveOverlay,
    useCommandEnv,
    useCommandHotkeys,
} from "@/commands"
import { GoToPageHost } from "@/features/pages"
import { CommandMenu } from "./CommandMenu"
import { ShortcutSheet } from "./ShortcutSheet"

const PALETTE_MOUNT_DELAY_MS = 500
const SUBJECT_SCOPES: readonly CommandScope[] = ["issue", "page", "session"]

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
    const active = useActiveOverlay()
    useCommandHotkeys(env)

    const [isPaletteMounted, setIsPaletteMounted] = useState(false)
    useEffect(() => {
        const timer = setTimeout(() => startTransition(() => setIsPaletteMounted(true)), PALETTE_MOUNT_DELAY_MS)
        return () => clearTimeout(timer)
    }, [])

    const available = useSameIds(commands.filter((command) => isCommandAvailable(command, getCommandContext(env))))
    const paletteCommands = useMemo(
        () =>
            available
                .filter((command) => command.id !== "open-command-menu")
                .sort((a, b) => Number(!SUBJECT_SCOPES.includes(a.scope)) - Number(!SUBJECT_SCOPES.includes(b.scope))),
        [available],
    )
    const shortcuts = useMemo(
        () => available.flatMap(({ id, title, section, hotkey }) => (hotkey ? [{ id, title, section, hotkey }] : [])),
        [available],
    )
    const selectCommand = useCallback(
        (command: (typeof commands)[number]) => {
            closeOverlay()
            runCommand(command, env)
        },
        [env],
    )

    return (
        <>
            {(isPaletteMounted || active === "command") && (
                <CommandMenu
                    open={active === "command"}
                    onOpenChange={setCommandMenuOpen}
                    commands={paletteCommands}
                    onSelect={selectCommand}
                />
            )}
            {env.workspace && <GoToPageHost workspace={env.workspace} />}
            <ShortcutSheet open={active === "shortcuts"} onOpenChange={setShortcutSheetOpen} shortcuts={shortcuts} />
        </>
    )
}

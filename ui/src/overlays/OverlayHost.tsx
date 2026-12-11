import { startTransition, useEffect, useState } from "react"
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

export function OverlayHost() {
    const env = useCommandEnv()
    const active = useActiveOverlay()
    useCommandHotkeys(env)

    const [isPaletteMounted, setIsPaletteMounted] = useState(false)
    useEffect(() => {
        const timer = setTimeout(() => startTransition(() => setIsPaletteMounted(true)), PALETTE_MOUNT_DELAY_MS)
        return () => clearTimeout(timer)
    }, [])

    const ctx = getCommandContext(env)
    const available = commands.filter((command) => isCommandAvailable(command, ctx))
    const paletteCommands = available
        .filter((command) => command.id !== "open-command-menu")
        .sort((a, b) => Number(!SUBJECT_SCOPES.includes(a.scope)) - Number(!SUBJECT_SCOPES.includes(b.scope)))
    const shortcuts = available.flatMap(({ id, title, section, hotkey }) =>
        hotkey ? [{ id, title, section, hotkey }] : [],
    )
    const setOpen = (name: OverlayName) => (open: boolean) => (open ? openOverlay(name) : closeOverlay())

    return (
        <>
            {(isPaletteMounted || active === "command") && (
                <CommandMenu
                    open={active === "command"}
                    onOpenChange={setOpen("command")}
                    commands={paletteCommands}
                    onSelect={(command) => {
                        closeOverlay()
                        runCommand(command, env)
                    }}
                />
            )}
            {env.workspace && <GoToPageHost workspace={env.workspace} />}
            <ShortcutSheet open={active === "shortcuts"} onOpenChange={setOpen("shortcuts")} shortcuts={shortcuts} />
        </>
    )
}

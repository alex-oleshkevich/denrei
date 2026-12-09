import {
    closeOverlay,
    commands,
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

export function OverlayHost() {
    const env = useCommandEnv()
    const active = useActiveOverlay()
    useCommandHotkeys(env)

    const available = commands.filter((command) => isCommandAvailable(command, env))
    const shortcuts = available.flatMap(({ id, title, section, hotkey }) =>
        hotkey ? [{ id, title, section, hotkey }] : [],
    )
    const setOpen = (name: OverlayName) => (open: boolean) => (open ? openOverlay(name) : closeOverlay())

    return (
        <>
            <CommandMenu
                open={active === "command"}
                onOpenChange={setOpen("command")}
                commands={available}
                onSelect={(command) => {
                    closeOverlay()
                    runCommand(command, env)
                }}
            />
            {env.workspace && <GoToPageHost workspace={env.workspace} />}
            <ShortcutSheet open={active === "shortcuts"} onOpenChange={setOpen("shortcuts")} shortcuts={shortcuts} />
        </>
    )
}

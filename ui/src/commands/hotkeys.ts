import { useHotkeys } from "@tanstack/react-hotkeys"
import type { FocusEvent } from "react"
import { isOverlayActive, isOverlayRequestPending } from "./overlay-store"
import type { CommandEnv } from "./registry"
import { boundCommands, getCommandContext, runCommand, useBoundCommandIds } from "./use-commands"

export const OVERLAY_SELECTOR = '[role="dialog"],[role="menu"]'

/** Whether the focus left a row for good. A menu, dialog or ⌘K over the row still acts on it; the dialog around it does not count. */
export function leavesRow({ currentTarget, relatedTarget }: FocusEvent) {
    if (currentTarget.contains(relatedTarget)) return false
    const overlay = relatedTarget?.closest(OVERLAY_SELECTOR)
    return !overlay || overlay.contains(currentTarget)
}

export const isOverlayOpen = () =>
    document.querySelector(
        '[role="dialog"]:not([data-slot="toast"], [hidden], [data-closed], :has([data-keys-pass])), [role="menu"]:not([data-closed]), [data-focus-pending]',
    ) !== null

const isShellDrawerOpen = () => document.querySelector("[data-shell-drawer]") !== null

export function useCommandHotkeys(env: CommandEnv) {
    useBoundCommandIds(env)
    useHotkeys(
        boundCommands(getCommandContext(env)).flatMap((command) =>
            [command.hotkey, command.otherHotkey]
                .filter((hotkey) => hotkey !== undefined)
                .map((hotkey) => ({
                    hotkey,
                    callback: (event: KeyboardEvent) => {
                        if (command.ignoresRepeat && event.repeat) return
                        if (
                            (!isOverlayOpen() && !isOverlayRequestPending()) ||
                            (command.inOverlay && (isOverlayActive("command") || isShellDrawerOpen()))
                        )
                            runCommand(command, env)
                    },
                })),
        ),
    )
}

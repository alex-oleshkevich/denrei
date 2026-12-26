import { useHotkeys } from "@tanstack/react-hotkeys"
import { isOverlayActive, isOverlayRequestPending } from "./overlay-store"
import type { CommandEnv } from "./registry"
import { boundCommands, getCommandContext, runCommand, useBoundCommandIds } from "./use-commands"

export const OVERLAY_SELECTOR = '[role="dialog"],[role="menu"]'

export const isOverlayOpen = () =>
    document.querySelector(
        '[role="dialog"]:not([data-slot="toast"], [hidden], [data-closed], :has([data-keys-pass])), [role="menu"]:not([data-closed]), [data-focus-pending]',
    ) !== null

const isShellDrawerOpen = () => document.querySelector("[data-shell-drawer]") !== null

let isHeld = false

/** Keeps single-key shortcuts from running until the next click, Escape or focus change: the keys typed meanwhile were meant for text that stopped taking them. */
export function holdKeys() {
    if (isHeld) return
    isHeld = true
    const release = (event: Event) => {
        if (event instanceof KeyboardEvent && event.key !== "Escape") return
        isHeld = false
        for (const type of ["pointerdown", "keydown", "focusin"]) window.removeEventListener(type, release, true)
    }
    for (const type of ["pointerdown", "keydown", "focusin"]) window.addEventListener(type, release, true)
}

const isHeldKey = (event: KeyboardEvent) => isHeld && !event.metaKey && !event.ctrlKey && !event.altKey

export function useCommandHotkeys(env: CommandEnv) {
    useBoundCommandIds(env)
    useHotkeys(
        boundCommands(getCommandContext(env)).flatMap((command) =>
            command.hotkey
                ? [
                      {
                          hotkey: command.hotkey,
                          callback: (event: KeyboardEvent) => {
                              if ((command.ignoresRepeat && event.repeat) || isHeldKey(event)) return
                              if (
                                  (!isOverlayOpen() && !isOverlayRequestPending()) ||
                                  (command.inOverlay && (isOverlayActive("command") || isShellDrawerOpen()))
                              )
                                  runCommand(command, env)
                          },
                      },
                  ]
                : [],
        ),
    )
}

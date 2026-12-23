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

export function useCommandHotkeys(env: CommandEnv) {
    useBoundCommandIds(env)
    useHotkeys(
        boundCommands(getCommandContext(env)).flatMap((command) =>
            command.hotkey
                ? [
                      {
                          hotkey: command.hotkey,
                          callback: (event: KeyboardEvent) => {
                              if (command.ignoresRepeat && event.repeat) return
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

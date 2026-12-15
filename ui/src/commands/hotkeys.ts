import { useHotkeys } from "@tanstack/react-hotkeys"
import { isOverlayActive, isOverlayRequestPending } from "./overlay-store"
import type { CommandEnv } from "./registry"
import { boundCommands, getCommandContext, runCommand, useMountedPagesVersion } from "./use-commands"

export const isOverlayOpen = () =>
    document.querySelector(
        '[role="dialog"]:not([data-slot="toast"], [hidden], [data-closed], :has([data-keys-pass])), [role="menu"]:not([data-closed]), [data-focus-pending]',
    ) !== null

export function useCommandHotkeys(env: CommandEnv) {
    useMountedPagesVersion()
    useHotkeys(
        boundCommands(getCommandContext(env)).flatMap((command) =>
            command.hotkey
                ? [
                      {
                          hotkey: command.hotkey,
                          callback: () => {
                              if (
                                  (!isOverlayOpen() && !isOverlayRequestPending()) ||
                                  (command.inOverlay && isOverlayActive("command"))
                              )
                                  runCommand(command, env)
                          },
                      },
                  ]
                : [],
        ),
    )
}

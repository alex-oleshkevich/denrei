import { useHotkeys } from "@tanstack/react-hotkeys"
import { type CommandEnv, commands } from "./registry"
import { isCommandAvailable, runCommand, useMountedPagesVersion } from "./use-commands"

export const isOverlayOpen = () =>
    document.querySelector('[role="dialog"]:not([data-slot="toast"]), [data-focus-pending]') !== null

export function useCommandHotkeys(env: CommandEnv) {
    useMountedPagesVersion()
    useHotkeys(
        commands.flatMap((command) =>
            command.hotkey && isCommandAvailable(command, env)
                ? [
                      {
                          hotkey: command.hotkey,
                          callback: () => {
                              if (command.inOverlay || !isOverlayOpen()) runCommand(command, env)
                          },
                      },
                  ]
                : [],
        ),
    )
}

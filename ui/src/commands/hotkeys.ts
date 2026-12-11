import { useHotkeys } from "@tanstack/react-hotkeys"
import { isOverlayActive } from "./overlay-store"
import { type Command, type CommandEnv, type CommandRunContext, commands, type IssuePickerContext } from "./registry"
import { getCommandContext, isCommandAvailable, runCommand, useMountedPagesVersion } from "./use-commands"

export const isOverlayOpen = () =>
    document.querySelector(
        '[role="dialog"]:not([data-slot="toast"], [hidden], [data-closed]), [role="menu"]:not([data-closed]), [data-focus-pending]',
    ) !== null

function useBoundHotkeys(
    ctx: CommandRunContext,
    isBound: (command: Command) => boolean,
    run: (command: Command) => void,
) {
    useHotkeys(
        commands.flatMap((command) =>
            command.hotkey && isBound(command) && isCommandAvailable(command, ctx)
                ? [{ hotkey: command.hotkey, callback: () => run(command) }]
                : [],
        ),
    )
}

export function useCommandHotkeys(env: CommandEnv) {
    useMountedPagesVersion()
    useBoundHotkeys(
        getCommandContext(env),
        () => true,
        (command) => {
            if (!isOverlayOpen() || (command.inOverlay && isOverlayActive("command"))) runCommand(command, env)
        },
    )
}

export function useIssuePickerHotkeys(issue: IssuePickerContext) {
    const ctx = { issue } as CommandRunContext
    useBoundHotkeys(
        ctx,
        (command) => command.scope === "issue",
        (command) => command.run(ctx as Required<CommandRunContext>),
    )
}

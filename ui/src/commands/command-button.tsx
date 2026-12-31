import { Button } from "@denrei/kit/components/ui/button"
import { type ComponentProps, useCallback } from "react"
import { type CommandEnv, commands } from "./registry"
import { runCommand, useCommandEnv } from "./use-commands"

export function useRunCommand() {
    const env = useCommandEnv()
    return useCallback(
        (commandId: string, overrides?: Partial<CommandEnv>) => {
            const command = commands.find((candidate) => candidate.id === commandId)
            if (command) runCommand(command, { ...env, ...overrides })
        },
        [env],
    )
}

type CommandButtonProps = Pick<
    ComponentProps<typeof Button>,
    "variant" | "size" | "className" | "children" | "aria-pressed"
> & {
    commandId: string
}

export function CommandButton({ commandId, children, ...props }: CommandButtonProps) {
    const runCommandById = useRunCommand()
    const title = commands.find((candidate) => candidate.id === commandId)?.title
    return (
        <Button {...props} aria-label={title} title={title} onClick={() => runCommandById(commandId)}>
            {children}
        </Button>
    )
}

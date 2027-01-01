import { type CommandContext, usePageCommandContext } from "@/commands"

/** Offers the commands of the focused label row in ⌘K. */
export function FocusedLabel({ context }: { context: CommandContext }) {
    usePageCommandContext(context)
    return null
}

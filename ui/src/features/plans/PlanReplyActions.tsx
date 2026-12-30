import { Button } from "@denrei/kit/components/ui/button"
import { commandActions, commandIdsOf } from "@/commands"

const REPLY_COMMAND_IDS = commandIdsOf("planReply")

export type PlanReplyActionsProps = {
    onUndo: () => void
    /** Only while the chat covers the plan. */
    onShow?: () => void
}

export function PlanReplyActions({ onUndo, onShow }: PlanReplyActionsProps) {
    const actions = commandActions(REPLY_COMMAND_IDS, { planReply: { undo: onUndo, show: onShow } })

    return (
        <div className="flex flex-wrap gap-2">
            {actions.map(
                (action) =>
                    "onSelect" in action && (
                        <Button
                            key={action.id}
                            variant="outline"
                            size="sm"
                            className="max-md:h-touch"
                            onClick={action.onSelect}
                        >
                            {action.label}
                        </Button>
                    ),
            )}
        </div>
    )
}

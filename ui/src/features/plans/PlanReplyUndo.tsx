import { Button } from "@denrei/kit/components/ui/button"
import { Undo2 } from "lucide-react"
import { commandActions, commandIdsOf } from "@/commands"

const REPLY_COMMAND_IDS = commandIdsOf("planReply")

export type PlanReplyUndoProps = { onUndo: () => void }

export function PlanReplyUndo({ onUndo }: PlanReplyUndoProps) {
    return commandActions(REPLY_COMMAND_IDS, { planReply: { undo: onUndo } }).map(
        (action) =>
            "onSelect" in action && (
                <Button
                    key={action.id}
                    variant="outline"
                    size="sm"
                    className="max-md:h-touch"
                    onClick={action.onSelect}
                >
                    <Undo2 />
                    {action.label}
                </Button>
            ),
    )
}

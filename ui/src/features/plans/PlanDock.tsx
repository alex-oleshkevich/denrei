import { Button } from "@denrei/kit/components/ui/button"
import { toast } from "@denrei/kit/components/ui/toast"
import { MessageSquare } from "lucide-react"

export type PlanDockProps = {
    /** Why nothing can be created now. */
    blocker: string | undefined
    onOpenChat: () => void
    onCreate: () => void
}

/** The two main actions of a plan, at the bottom edge of a phone. */
export function PlanDock({ blocker, onOpenChat, onCreate }: PlanDockProps) {
    return (
        <div className="flex shrink-0 gap-2 border-line-secondary border-t bg-panel px-4 pt-2 pb-safe-keyboard">
            <Button variant="outline" onClick={onOpenChat} className="flex-1">
                <MessageSquare /> Chat
            </Button>
            <Button
                // A phone has no tooltip, so a tap says why.
                aria-disabled={blocker !== undefined}
                aria-description={blocker}
                onClick={blocker ? () => toast.add({ title: blocker }) : onCreate}
                className="flex-1 aria-disabled:opacity-50"
            >
                Create
            </Button>
        </div>
    )
}

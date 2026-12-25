import { CollapsibleLabel } from "@denrei/kit/components/app/responsive"
import { Button } from "@denrei/kit/components/ui/button"
import { Paperclip } from "lucide-react"

export type PlanReferencesButtonProps = { workspace: string; planId: string }

export function PlanReferencesButton(_: PlanReferencesButtonProps) {
    return (
        <Button variant="ghost">
            <Paperclip />
            <CollapsibleLabel>References</CollapsibleLabel>
        </Button>
    )
}

import { ConfirmDialog } from "@denrei/kit/components/app/confirm-dialog"

export type DeleteLoopDialogProps = {
    title: string
    open: boolean
    onOpenChange: (open: boolean) => void
    onConfirm: () => void
}

export function DeleteLoopDialog({ title, open, onOpenChange, onConfirm }: DeleteLoopDialogProps) {
    return (
        <ConfirmDialog
            title="Delete this loop?"
            description={`“${title}” stops running. Its past runs stay in Sessions.`}
            confirmLabel="Delete"
            open={open}
            onOpenChange={onOpenChange}
            onConfirm={onConfirm}
        />
    )
}

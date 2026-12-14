import { ConfirmDialog } from "@denrei/kit/components/app/confirm-dialog"

export type DeleteEpicDialogProps = { open: boolean; onOpenChange: (open: boolean) => void; onConfirm: () => void }

export function DeleteEpicDialog({ open, onOpenChange, onConfirm }: DeleteEpicDialogProps) {
    return (
        <ConfirmDialog
            open={open}
            onOpenChange={onOpenChange}
            title="Delete this epic?"
            description="Its issues stay in the project, without an epic."
            confirmLabel="Delete epic"
            onConfirm={onConfirm}
        />
    )
}

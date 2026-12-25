import { ConfirmDialog } from "@denrei/kit/components/app/confirm-dialog"
import type { EnvironmentData } from "./environments-data"

export type DeleteEnvironmentDialogProps = {
    environment: Pick<EnvironmentData, "name" | "pull_request_url">
    onConfirm: () => void
    onClose: () => void
}

export function DeleteEnvironmentDialog({ environment, onConfirm, onClose }: DeleteEnvironmentDialogProps) {
    return (
        <ConfirmDialog
            open
            onOpenChange={(open) => !open && onClose()}
            title={`Delete ${environment.name}?`}
            description={
                environment.pull_request_url
                    ? "Denrei forgets this preview and its deployments. What runs there does not stop."
                    : "Denrei forgets this environment and its deployments. What runs there does not stop."
            }
            confirmLabel="Delete environment"
            onConfirm={onConfirm}
        />
    )
}

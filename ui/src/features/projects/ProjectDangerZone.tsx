import { SettingsBox, SettingsGroup, SettingsRow } from "@denrei/kit/components/app/settings/layout"
import { TypeToConfirmDialog } from "@denrei/kit/components/app/type-to-confirm-dialog"
import { Button } from "@denrei/kit/components/ui/button"
import { Trash2 } from "lucide-react"
import { useState } from "react"

export type ProjectDangerZoneProps = {
    projectName: string
    onDelete: () => Promise<unknown>
}

export function ProjectDangerZone({ projectName, onDelete }: ProjectDangerZoneProps) {
    const [isDeleting, setIsDeleting] = useState(false)

    return (
        <SettingsGroup title="Danger zone">
            <SettingsBox>
                <SettingsRow
                    columns
                    icon={<Trash2 />}
                    title="Delete project"
                    description="Delete this project and everything in it"
                    control={
                        <Button variant="ghost" onClick={() => setIsDeleting(true)}>
                            Delete…
                        </Button>
                    }
                />
            </SettingsBox>
            <TypeToConfirmDialog
                open={isDeleting}
                onOpenChange={setIsDeleting}
                title={`Delete ${projectName}?`}
                phrase={projectName}
                confirmLabel="Delete project"
                onConfirm={onDelete}
            >
                Its issues, epics, pages and files are deleted for good. This cannot be undone.
            </TypeToConfirmDialog>
        </SettingsGroup>
    )
}

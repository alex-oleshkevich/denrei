import type { ReferenceRowActions } from "@denrei/kit/components/app/reference-row"
import { Button } from "@denrei/kit/components/ui/button"
import { Paperclip } from "lucide-react"
import { useState } from "react"
import { usePageCommandContext } from "@/commands"
import { useFilePicker } from "@/features/issues"
import { usePlanReferences } from "./plan-references-data"
import { ReferencesDialog } from "./ReferencesDialog"

export type PlanReferencesButtonProps = { workspace: string; planId: string }

export function PlanReferencesButton({ workspace, planId }: PlanReferencesButtonProps) {
    const [isOpen, setOpen] = useState(false)
    const [isAddingLink, setAddingLink] = useState(false)
    const [active, setActive] = useState<ReferenceRowActions>()
    const references = usePlanReferences(workspace, planId, isOpen)
    const { picker, openPicker } = useFilePicker(references.addFiles)

    const open = () => setOpen(true)
    usePageCommandContext({
        planReferences: {
            reference: isOpen ? active : undefined,
            open,
            addFile: () => {
                open()
                openPicker()
            },
            addLink: () => {
                open()
                setAddingLink(true)
            },
        },
    })

    return (
        <>
            <Button variant="ghost" title="References" onClick={open} className="max-md:min-w-touch">
                <Paperclip />
                <span className="@max-3xl/main:sr-only">References</span>
            </Button>
            {picker}
            <ReferencesDialog
                open={isOpen}
                onOpenChange={setOpen}
                isAddingLink={isAddingLink}
                onAddingLinkChange={setAddingLink}
                items={references.items}
                uploads={references.uploads}
                isLoading={references.isLoading}
                hasError={references.hasError}
                onRetry={references.retry}
                onPickFiles={openPicker}
                onAddFiles={references.addFiles}
                onRetryUpload={references.retryUpload}
                onDismissUpload={references.dismissUpload}
                onAddLink={references.addLink}
                onNameChange={(reference_id, name) => void references.change(reference_id, { name })}
                onSummaryChange={(reference_id, summary) => void references.change(reference_id, { summary })}
                onActive={setActive}
                onRemove={(reference, onUndo) => {
                    setActive(undefined)
                    void references.remove(reference, onUndo)
                }}
            />
        </>
    )
}

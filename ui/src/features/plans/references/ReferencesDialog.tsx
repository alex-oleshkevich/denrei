import { AddLinkDialog } from "@denrei/kit/components/app/add-link-dialog"
import { BlockState } from "@denrei/kit/components/app/block-state"
import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { ReferenceList } from "@denrei/kit/components/app/reference-list"
import type { ReferenceRowActions } from "@denrei/kit/components/app/reference-row"
import { Button } from "@denrei/kit/components/ui/button"
import { cn } from "@denrei/kit/lib/utils"
import { Link2, Upload as UploadIcon } from "lucide-react"
import { type ClipboardEvent, useRef } from "react"
import { type ReferenceData, type ReferenceItem, useFileDrop } from "@/features/issues"
import type { Upload } from "./plan-references-data"
import { UploadRow } from "./UploadRow"

export type ReferencesDialogProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    isAddingLink: boolean
    onAddingLinkChange: (isAddingLink: boolean) => void
    items: readonly ReferenceItem[]
    uploads: readonly Upload[]
    isLoading: boolean
    hasError: boolean
    onRetry: () => void
    onPickFiles: () => void
    onAddFiles: (files: File[]) => void
    onRetryUpload: (upload: Upload) => void
    onDismissUpload: (upload_id: string) => void
    onAddLink: (link: { url: string; name: string }) => void
    onNameChange: (reference_id: string, name: string) => void
    onSummaryChange: (reference_id: string, summary: string) => void
    onRemove: (reference: ReferenceData, onUndo: () => void) => void
    /** The actions of the plan's own reference that has focus. */
    onActive: (actions: ReferenceRowActions | undefined) => void
}

export function ReferencesDialog({
    open,
    onOpenChange,
    isAddingLink,
    onAddingLinkChange,
    items,
    uploads,
    isLoading,
    hasError,
    onRetry,
    onPickFiles,
    onAddFiles,
    onRetryUpload,
    onDismissUpload,
    onAddLink,
    onNameChange,
    onSummaryChange,
    onRemove,
    onActive,
}: ReferencesDialogProps) {
    const addFile = useRef<HTMLButtonElement>(null)
    const { isDragging, dropProps } = useFileDrop(onAddFiles)
    const own = items.filter(({ is_inherited }) => !is_inherited)
    const inherited = items.filter(({ is_inherited }) => is_inherited)

    const pasteFiles = (event: ClipboardEvent) => {
        const files = [...event.clipboardData.files]
        if (files.length === 0) return
        event.preventDefault()
        onAddFiles(files)
    }

    return (
        <DialogShell
            open={open}
            onOpenChange={onOpenChange}
            title="References"
            description="Files and links that agents read when they work on this plan."
            secondary={false}
            primary={{ label: "Done", onClick: () => onOpenChange(false) }}
            initialFocus={addFile}
        >
            <div
                {...dropProps}
                onPaste={pasteFiles}
                className={cn(
                    "flex flex-col gap-3 rounded-lg",
                    isDragging && "ring-2 ring-brand ring-offset-4 ring-offset-popover",
                )}
            >
                <div className="flex flex-wrap gap-2">
                    <Button
                        ref={addFile}
                        variant="outline"
                        size="sm"
                        onFocus={() => onActive(undefined)}
                        onClick={onPickFiles}
                    >
                        <UploadIcon /> Add files
                    </Button>
                    <Button
                        variant="outline"
                        size="sm"
                        onFocus={() => onActive(undefined)}
                        onClick={() => onAddingLinkChange(true)}
                    >
                        <Link2 /> Add link
                    </Button>
                </div>
                {uploads.length > 0 && (
                    <ul aria-label="Uploads" className="flex flex-col divide-y divide-line-secondary">
                        {uploads.map((upload) => (
                            <UploadRow
                                key={upload.upload_id}
                                upload={upload}
                                onRetry={() => {
                                    addFile.current?.focus()
                                    onRetryUpload(upload)
                                }}
                                onDismiss={() => {
                                    addFile.current?.focus()
                                    onDismissUpload(upload.upload_id)
                                }}
                            />
                        ))}
                    </ul>
                )}
                <BlockState
                    isLoading={isLoading}
                    loadingLabel="Loading references"
                    error={hasError ? "Check your connection and try again." : undefined}
                    errorTitle="Could not load the references"
                    onRetry={onRetry}
                >
                    {own.length > 0 ? (
                        <ReferenceList
                            label="References of this plan"
                            items={own}
                            onNameChange={onNameChange}
                            onSummaryChange={onSummaryChange}
                            onItemActive={onActive}
                            onRemove={(reference) => {
                                // The open menu makes the dialog inert, so focus waits until it closes.
                                if (own.length === 1) setTimeout(() => addFile.current?.focus())
                                onRemove(reference, () => addFile.current?.focus())
                            }}
                        />
                    ) : (
                        uploads.length === 0 && (
                            <p className="py-4 text-fg-tertiary text-ui">
                                No references on this plan yet. Drop files here, paste an image or add a link.
                            </p>
                        )
                    )}
                    {inherited.length > 0 && (
                        <section aria-label="From the project">
                            <h3 className="pt-2 font-medium text-fg-tertiary text-meta">From the project</h3>
                            <ReferenceList label="References of the project" items={inherited} />
                        </section>
                    )}
                </BlockState>
            </div>
            <AddLinkDialog open={isAddingLink} onOpenChange={onAddingLinkChange} onAdd={onAddLink} />
        </DialogShell>
    )
}

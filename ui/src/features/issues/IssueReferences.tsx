import { AddLinkDialog } from "@denrei/kit/components/app/add-link-dialog"
import { CollapsibleSection } from "@denrei/kit/components/app/collapsible-section"
import { ReferenceList } from "@denrei/kit/components/app/reference-list"
import { Button } from "@denrei/kit/components/ui/button"
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@denrei/kit/components/ui/dropdown-menu"
import { cn } from "@denrei/kit/lib/utils"
import { Plus } from "lucide-react"
import { type DragEvent, memo, type ReactElement, useLayoutEffect, useRef, useState } from "react"
import type { ReferenceData, ReferenceItem } from "./references-data"

export function useFilePicker(onFiles: (files: File[]) => void) {
    const input = useRef<HTMLInputElement>(null)
    const picker = (
        <input
            ref={input}
            type="file"
            multiple
            hidden
            aria-label="Upload references"
            onChange={(event) => {
                onFiles([...(event.target.files ?? [])])
                event.target.value = ""
            }}
        />
    )
    return { picker, openPicker: () => input.current?.click() }
}

const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes("Files")

/** Props for the element that files can be dropped on. */
export function useFileDrop(onFiles: (files: File[]) => void) {
    const [isDragging, setDragging] = useState(false)
    const dropProps = {
        onDragOver: (event: DragEvent) => hasFiles(event) && event.preventDefault(),
        onDragEnter: (event: DragEvent) => hasFiles(event) && setDragging(true),
        onDragLeave: (event: DragEvent) =>
            event.currentTarget.contains(event.relatedTarget as Node) || setDragging(false),
        onDrop: (event: DragEvent) => {
            if (!hasFiles(event)) return
            event.preventDefault()
            setDragging(false)
            onFiles([...event.dataTransfer.files])
        },
    }
    return { isDragging, dropProps }
}

export type IssueReferencesProps = {
    items: readonly ReferenceItem[]
    onPick: () => void
    onDropFiles: (files: File[]) => void
    onAddLink: (link: { url: string; name: string }) => void
    onSummaryChange: (referenceId: string, summary: string) => void
    onRemove: (reference: ReferenceData) => void
}

export const IssueReferences = memo(function IssueReferences({
    items,
    onPick,
    onDropFiles,
    onAddLink,
    onSummaryChange,
    onRemove,
}: IssueReferencesProps) {
    const [isAddingLink, setAddingLink] = useState(false)
    const { isDragging, dropProps } = useFileDrop(onDropFiles)
    const addButton = useRef<HTMLButtonElement>(null)
    const isRemoving = useRef(false)

    // The list goes away with its last row, so focus goes to the button that takes its place.
    useLayoutEffect(() => {
        if (isRemoving.current && items.length === 0) addButton.current?.focus()
        isRemoving.current = false
    }, [items])

    const menu = (trigger: ReactElement) => (
        <DropdownMenu>
            <DropdownMenuTrigger render={trigger} />
            <DropdownMenuContent align="start" landmarkLabel="Add link or file">
                <DropdownMenuItem onClick={onPick}>Upload file</DropdownMenuItem>
                <DropdownMenuItem onClick={() => setAddingLink(true)}>Add link</DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    )

    return (
        <div {...dropProps} className={cn("mt-2", isDragging && "rounded-lg ring-2 ring-brand")}>
            {items.length === 0 ? (
                menu(
                    <Button ref={addButton} variant="ghost" size="sm" className="max-md:-ml-3">
                        <Plus /> Add link or file
                    </Button>,
                )
            ) : (
                <CollapsibleSection
                    title="References"
                    storageKey="denrei.issue.references"
                    actions={menu(
                        <Button variant="ghost" size="icon-sm" aria-label="Add link or file">
                            <Plus />
                        </Button>,
                    )}
                >
                    <ReferenceList
                        label="References"
                        items={items}
                        onSummaryChange={onSummaryChange}
                        onRemove={(reference) => {
                            isRemoving.current = true
                            onRemove(reference)
                        }}
                    />
                </CollapsibleSection>
            )}
            <AddLinkDialog open={isAddingLink} onOpenChange={setAddingLink} onAdd={onAddLink} />
        </div>
    )
})

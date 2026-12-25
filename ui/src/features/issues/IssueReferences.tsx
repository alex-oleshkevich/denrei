import { AddLinkDialog } from "@denrei/kit/components/app/add-link-dialog"
import { CollapsibleSection } from "@denrei/kit/components/app/collapsible-section"
import { Lightbox } from "@denrei/kit/components/app/lightbox"
import { ReferenceRow } from "@denrei/kit/components/app/reference-row"
import { Button } from "@denrei/kit/components/ui/button"
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@denrei/kit/components/ui/dropdown-menu"
import { cn } from "@denrei/kit/lib/utils"
import { Plus } from "lucide-react"
import { type DragEvent, memo, type ReactElement, useMemo, useRef, useState } from "react"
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
    const [isDragging, setDragging] = useState(false)
    const [lightbox, setLightbox] = useState<string | null>(null)
    const images = useMemo(
        () =>
            items.flatMap(({ kind, href, reference_id, name }) =>
                kind === "image" && href ? [{ id: reference_id, name, url: href }] : [],
            ),
        [items],
    )

    const lightboxIndex = lightbox === null ? -1 : images.findIndex((image) => image.id === lightbox)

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
        // biome-ignore lint/a11y/noStaticElementInteractions: a file drop target has no keyboard form; the Add menu is the keyboard path
        <div
            onDragOver={(event) => hasFiles(event) && event.preventDefault()}
            onDragEnter={(event) => hasFiles(event) && setDragging(true)}
            onDragLeave={(event) => event.currentTarget.contains(event.relatedTarget as Node) || setDragging(false)}
            onDrop={(event) => {
                if (!hasFiles(event)) return
                event.preventDefault()
                setDragging(false)
                onDropFiles([...event.dataTransfer.files])
            }}
            className={cn("mt-2", isDragging && "rounded-lg ring-2 ring-brand")}
        >
            {items.length === 0 ? (
                menu(
                    <Button variant="ghost" size="sm" className="max-md:-ml-3">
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
                    <ul aria-label="References" className="flex flex-col divide-y divide-line-secondary">
                        {items.map((item) => (
                            <ReferenceRow
                                key={item.reference_id}
                                name={item.name}
                                kind={item.kind}
                                url={item.href}
                                summary={item.summary}
                                onPreview={() => setLightbox(item.reference_id)}
                                onSummaryChange={(summary) => onSummaryChange(item.reference_id, summary)}
                                onRemove={() => onRemove(item)}
                            />
                        ))}
                    </ul>
                </CollapsibleSection>
            )}
            <Lightbox
                images={images}
                index={lightboxIndex < 0 ? null : lightboxIndex}
                onIndexChange={(index) => setLightbox(images[index]?.id ?? null)}
                onClose={() => setLightbox(null)}
            />
            <AddLinkDialog open={isAddingLink} onOpenChange={setAddingLink} onAdd={onAddLink} />
        </div>
    )
})

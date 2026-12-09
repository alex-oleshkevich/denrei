import {
    DocumentEditor,
    type ReferenceSource,
    type RenderReference,
    type ResolveFile,
    type UploadFile,
} from "@denrei/editor"
import { EmojiPicker } from "@denrei/kit/components/app/emoji-picker"
import { Button } from "@denrei/kit/components/ui/button"
import { TriangleAlert } from "lucide-react"
import { memo, useEffect, useRef } from "react"
import type { PageChange, PageConflict, PageDetailData } from "./pages-data"

const MAX_TITLE_LENGTH = 255
const NEW_PAGE_TITLE = "Untitled"
const INDEX_PLACEHOLDER = "Link pages here with [[ …"

export type PageDocumentProps = {
    page: PageDetailData
    references: readonly ReferenceSource[]
    renderReference?: RenderReference
    upload: UploadFile
    resolveFile: ResolveFile
    conflict?: PageConflict
    onChange: (change: PageChange) => void
    onReload: () => void
    onCopyMine: () => void
}

export const PageDocument = memo(function PageDocument({
    page,
    references,
    renderReference,
    upload,
    resolveFile,
    conflict,
    onChange,
    onReload,
    onCopyMine,
}: PageDocumentProps) {
    const titleField = useRef<HTMLTextAreaElement>(null)
    useEffect(() => {
        if (page.discardable) titleField.current?.select()
    }, [page.discardable])

    const saveTitle = (field: HTMLTextAreaElement) => {
        const title = field.value.trim()
        if (!title) field.value = page.title
        else if (title !== page.title) onChange({ title })
    }

    return (
        <article className="mx-auto flex min-h-full w-full max-w-3xl flex-col @2xl/main:px-10 px-4 pt-8 pb-12">
            {conflict && (
                <div
                    role="alert"
                    className="mb-4 flex flex-wrap items-center gap-2 rounded-lg bg-band px-3 py-2 text-fg-secondary text-ui"
                >
                    <TriangleAlert aria-hidden className="size-4 text-warning" />
                    <span className="min-w-0 flex-1">This page changed since you opened it.</span>
                    <div className="flex w-full gap-2 @md/main:ml-auto @md/main:w-auto">
                        <Button variant="outline" size="sm" onClick={onCopyMine}>
                            Copy my text
                        </Button>
                        <Button size="sm" onClick={onReload}>
                            Reload
                        </Button>
                    </div>
                </div>
            )}
            <EmojiPicker
                value={page.icon}
                onChange={(icon) => onChange({ icon })}
                label="Choose an icon"
                removeLabel="Remove icon"
                searchLabel="Search emoji"
                emptyLabel="No emoji found"
            />
            <textarea
                key={`${page.page_id}:${page.title}`}
                ref={titleField}
                data-page-title
                aria-label="Page title"
                defaultValue={page.title}
                placeholder={NEW_PAGE_TITLE}
                rows={1}
                maxLength={MAX_TITLE_LENGTH}
                readOnly={page.deleted_at !== null}
                onFocus={(event) => event.currentTarget.value === NEW_PAGE_TITLE && event.currentTarget.select()}
                onBlur={(event) => saveTitle(event.target)}
                onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing) return
                    if (event.key === "Escape") event.currentTarget.value = page.title
                    if (event.key !== "Enter" && event.key !== "Escape") return
                    event.preventDefault()
                    event.currentTarget.blur()
                }}
                className="field-sizing-content mt-2 resize-none bg-transparent font-semibold text-fg-primary text-title outline-none placeholder:text-fg-quaternary"
            />
            <div className="mt-3 flex flex-1 flex-col">
                <DocumentEditor
                    key={page.page_id}
                    value={page.body}
                    onCommit={(body) =>
                        !conflict && body !== page.body && onChange({ body, base_version: page.version })
                    }
                    references={references}
                    renderReference={renderReference}
                    upload={upload}
                    resolveFile={resolveFile}
                    editable={page.deleted_at === null}
                    placeholder={page.is_index ? INDEX_PLACEHOLDER : undefined}
                    aria-label="Page body"
                />
            </div>
        </article>
    )
})

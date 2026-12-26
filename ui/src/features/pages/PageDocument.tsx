import {
    type Collaboration,
    CollaborativeEditor,
    DocumentEditor,
    type ReferenceSource,
    type RenderReference,
    type ResolveFile,
    type UploadFile,
} from "@denrei/editor"
import { EmojiPicker } from "@denrei/kit/components/app/emoji-picker"
import { DocumentOutline, DocumentOutlineSheet } from "@denrei/kit/components/app/outline"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { cn } from "@denrei/kit/lib/utils"
import { memo, type ReactNode, useEffect, useLayoutEffect, useRef } from "react"
import { holdKeys } from "@/commands"
import { PageSyncNotice, type PageSyncState } from "./PageSyncNotice"
import type { PageChange, PageDetailData } from "./pages-data"
import { takeTypedTitle } from "./title-draft"

const MAX_TITLE_LENGTH = 255
const TITLE_SAVE_DELAY_MS = 600
const NEW_PAGE_TITLE = "Untitled"
const BODY_PLACEHOLDER = "Write something. Type / for blocks, [[ or # for objects, @ for people."

export type PageDocumentProps = {
    page: PageDetailData
    references: readonly ReferenceSource[]
    renderReference?: RenderReference
    upload: UploadFile
    resolveFile: ResolveFile
    collaboration?: Collaboration
    notice?: PageSyncState
    editable?: boolean
    onCopyMine: () => void
    onChange: (change: PageChange) => unknown
    subpages?: ReactNode
}

export const PageDocument = memo(function PageDocument({
    page,
    references,
    renderReference,
    upload,
    resolveFile,
    collaboration,
    notice,
    editable = true,
    onCopyMine,
    onChange,
    subpages,
}: PageDocumentProps) {
    const isMobile = useIsMobile()
    const titleField = useRef<HTMLTextAreaElement>(null)
    const bodyRef = useRef<HTMLDivElement>(null)
    const articleRef = useRef<HTMLElement>(null)
    const isInPage = useRef(false)
    const isWritable = page.deleted_at === null && collaboration !== undefined && editable
    const saveTimer = useRef<number>(undefined)
    const latestOnChange = useRef(onChange)
    latestOnChange.current = onChange

    // Focus may leave with the editor that is taken away, so the last place it went to counts.
    useEffect(() => {
        const track = (event: FocusEvent) => {
            isInPage.current = event.target instanceof Node && articleRef.current?.contains(event.target) === true
        }
        document.addEventListener("focusin", track)
        return () => document.removeEventListener("focusin", track)
    }, [])

    // When the page stops taking keys while someone types, the keys they type next must not run shortcuts.
    useLayoutEffect(() => {
        if (isWritable || !isInPage.current) return
        isInPage.current = false
        holdKeys()
    }, [isWritable])
    useEffect(() => {
        const field = titleField.current
        if (!field || !page.discardable) return
        field.select()
        const typed = takeTypedTitle().slice(0, MAX_TITLE_LENGTH)
        if (!typed) return
        field.value = typed
        field.setSelectionRange(typed.length, typed.length)
        latestOnChange.current({ title: typed })
    }, [page.discardable])

    useEffect(() => {
        const field = titleField.current
        if (field && field !== document.activeElement) field.value = page.title
    }, [page.title])

    const latestTitle = useRef(page.title)
    latestTitle.current = page.title
    useEffect(() => {
        const field = titleField.current
        return () => {
            window.clearTimeout(saveTimer.current)
            const title = field?.value.trim()
            if (title && title !== latestTitle.current) latestOnChange.current({ title })
        }
    }, [])

    const saveTitle = (field: HTMLTextAreaElement) => {
        window.clearTimeout(saveTimer.current)
        const title = field.value.trim()
        if (!title) field.value = page.title
        else if (title !== page.title) {
            Promise.resolve(onChange({ title })).then((saved) => {
                if (saved === false) field.value = page.title
            })
        }
    }

    return (
        <>
            {!isMobile && (
                <div className="sticky top-6 z-10 hidden h-0 @2xl/main:block">
                    <div className="absolute top-0 right-3">
                        <DocumentOutline container={bodyRef} className="max-h-[50svh]" />
                    </div>
                </div>
            )}
            <article
                ref={articleRef}
                className={cn(
                    page.full_width ? "doc-column-full" : "doc-column",
                    "flex min-h-full shrink-0 flex-col pt-8 pb-12 max-md:pt-4",
                )}
            >
                {notice && <PageSyncNotice state={notice} onCopyMine={onCopyMine} />}
                <div className="group/reveal flex flex-col">
                    <EmojiPicker
                        value={page.icon}
                        onChange={(icon) => onChange({ icon })}
                        label="Choose an icon"
                        removeLabel="Remove icon"
                        searchLabel="Search emoji"
                        emptyLabel="No emoji found"
                        revealOnHover
                    />
                    <textarea
                        key={page.page_id}
                        ref={titleField}
                        data-page-title
                        aria-label="Page title"
                        defaultValue={page.title}
                        placeholder={NEW_PAGE_TITLE}
                        rows={1}
                        maxLength={MAX_TITLE_LENGTH}
                        readOnly={page.deleted_at !== null}
                        onFocus={(event) =>
                            event.currentTarget.value === NEW_PAGE_TITLE && event.currentTarget.select()
                        }
                        onMouseDown={(event) => {
                            const field = event.currentTarget
                            if (field.value !== NEW_PAGE_TITLE) return
                            event.preventDefault()
                            field.focus()
                            field.select()
                        }}
                        onInput={(event) => {
                            const field = event.currentTarget
                            window.clearTimeout(saveTimer.current)
                            saveTimer.current = window.setTimeout(
                                () => field.value.trim() && saveTitle(field),
                                TITLE_SAVE_DELAY_MS,
                            )
                        }}
                        onBlur={(event) => saveTitle(event.target)}
                        onKeyDown={(event) => {
                            if (event.nativeEvent.isComposing) return
                            if (event.key === "Escape") {
                                window.clearTimeout(saveTimer.current)
                                event.currentTarget.value = page.title
                            }
                            if (event.key !== "Enter" && event.key !== "Escape") return
                            event.preventDefault()
                            event.currentTarget.blur()
                            if (event.key === "Enter")
                                event.currentTarget
                                    .closest("article")
                                    ?.querySelector<HTMLElement>('[aria-label="Page body"]')
                                    ?.focus()
                        }}
                        className="field-sizing-content mt-2 wrap-anywhere resize-none bg-transparent text-fg-primary text-doc-title outline-none placeholder:text-fg-quaternary"
                    />
                </div>
                {isMobile && <DocumentOutlineSheet container={bodyRef} className="-ml-2 mt-1 self-start" />}
                <div className="mt-3 flex flex-col">
                    <div
                        ref={bodyRef}
                        data-page-body
                        // The phone's sticky header and tab bar and the sticky notice cover the scroller's edges, so the caret keeps clear.
                        className={cn(
                            "flex min-h-24 flex-col max-md:[&_.ProseMirror_*]:scroll-mt-[calc(var(--spacing-header)+env(safe-area-inset-top))] max-md:[&_.ProseMirror_*]:scroll-mb-(--mobile-nav-height)",
                            notice &&
                                "[&_.ProseMirror_*]:scroll-mt-24 max-md:[&_.ProseMirror_*]:scroll-mt-[calc(var(--spacing-header)+env(safe-area-inset-top)+6rem)]",
                        )}
                    >
                        {collaboration ? (
                            <CollaborativeEditor
                                collaboration={collaboration}
                                value={page.body}
                                references={references}
                                renderReference={renderReference}
                                upload={upload}
                                resolveFile={resolveFile}
                                editable={editable}
                                placeholder={BODY_PLACEHOLDER}
                                aria-label="Page body"
                            />
                        ) : (
                            <DocumentEditor
                                key={page.page_id}
                                value={page.body}
                                references={references}
                                renderReference={renderReference}
                                resolveFile={resolveFile}
                                editable={false}
                                aria-label="Page body"
                            />
                        )}
                    </div>
                    {subpages}
                </div>
            </article>
        </>
    )
})

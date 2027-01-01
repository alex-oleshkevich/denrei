import {
    DocumentEditor,
    type ReferenceSource,
    type RenderReference,
    type ResolveFile,
    type UploadFile,
} from "@denrei/editor"
import { useSavedText } from "@denrei/kit/lib/use-saved-text"
import { memo, type ReactNode, useEffect, useRef, useState } from "react"
import { useUnsavedGuard } from "@/lib/use-unsaved-guard"
import { type IssueChange, type IssueData, TITLE_MAX_LENGTH } from "./issues-data"
import type { IssueChangeHandler } from "./use-issue-properties"

export type IssueMainProps = {
    issue: IssueData
    onChange: IssueChangeHandler
    references?: readonly ReferenceSource[]
    renderReference?: RenderReference
    upload?: UploadFile
    resolveFile?: ResolveFile
    properties?: ReactNode
    children?: ReactNode
}

export const IssueMain = memo(function IssueMain({
    issue,
    onChange,
    references,
    renderReference,
    upload,
    resolveFile,
    properties,
    children,
}: IssueMainProps) {
    const titleField = useSavedText(issue.title)
    const sentTitle = useRef(issue.title)
    useEffect(() => {
        sentTitle.current = issue.title
    }, [issue.title])

    const onChangeRef = useRef(onChange)
    useEffect(() => {
        onChangeRef.current = onChange
    })

    const unsaved = useRef<{ change: IssueChange; send: IssueChangeHandler }>(undefined)
    const [saving, setSaving] = useState(0)
    const [failed, setFailed] = useState(false)
    useUnsavedGuard(saving > 0 || failed)
    const save = async (change: IssueChange, send = onChangeRef.current) => {
        setSaving((count) => count + 1)
        try {
            const saved = await send(change)
            const pending = unsaved.current?.send === send ? unsaved.current.change : {}
            if (saved === false) unsaved.current = { change: { ...pending, ...change }, send }
            else for (const field of Object.keys(change)) delete pending[field as keyof IssueChange]
            setFailed(!!unsaved.current && Object.keys(unsaved.current.change).length > 0)
        } finally {
            setSaving((count) => count - 1)
        }
    }

    useEffect(() => {
        const retry = () => {
            const pending = unsaved.current
            unsaved.current = undefined
            if (pending) save(pending.change, pending.send)
        }
        window.addEventListener("online", retry)
        return () => window.removeEventListener("online", retry)
    })

    const saveTitle = (field: HTMLTextAreaElement) => {
        const title = field.value.trim()
        if (!title) field.value = sentTitle.current
        else if (title !== sentTitle.current) {
            const previous = sentTitle.current
            sentTitle.current = title
            save({ title }).then(() => {
                if (unsaved.current?.change.title === title && sentTitle.current === title) sentTitle.current = previous
            })
        }
    }

    // biome-ignore lint/correctness/useExhaustiveDependencies: flush the pending title when the issue changes or the page unmounts
    useEffect(() => {
        const field = titleField.current
        return () => {
            if (field) saveTitle(field)
        }
    }, [issue.issue_id])

    return (
        <article className="doc-column flex flex-col pt-8 pb-12 max-md:pt-4">
            <h2 className="sr-only">{issue.title}</h2>
            <textarea
                key={`${issue.issue_id}:title`}
                ref={titleField}
                aria-label="Issue title"
                defaultValue={issue.title}
                rows={1}
                maxLength={TITLE_MAX_LENGTH}
                onBlur={(event) => saveTitle(event.target)}
                onKeyDown={(event) => {
                    if (event.key === "Escape") {
                        event.currentTarget.value = sentTitle.current
                        event.currentTarget.blur()
                        return
                    }
                    if (event.key !== "Enter" || event.nativeEvent.isComposing) return
                    event.preventDefault()
                    event.currentTarget.blur()
                    event.currentTarget
                        .closest("article")
                        ?.querySelector<HTMLElement>('[aria-label="Description"]')
                        ?.focus()
                }}
                className="field-sizing-content wrap-anywhere resize-none bg-transparent text-fg-primary text-doc-title outline-none max-md:text-doc-h2 supports-[field-sizing:content]:overflow-y-hidden"
            />
            {properties && <div className="mt-3">{properties}</div>}
            <div className="mt-3">
                <DocumentEditor
                    key={issue.issue_id}
                    value={issue.description}
                    onCommit={(description) => save({ description })}
                    references={references}
                    renderReference={renderReference}
                    upload={upload}
                    resolveFile={resolveFile}
                    aria-label="Description"
                    placeholder="Add description…"
                />
            </div>
            {children}
        </article>
    )
})

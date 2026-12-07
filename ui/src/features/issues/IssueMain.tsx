import {
    DocumentEditor,
    type ReferenceSource,
    type RenderReference,
    type ResolveFile,
    type UploadFile,
} from "@denrei/editor"
import { memo, type ReactNode, useEffect, useRef } from "react"
import type { IssueData } from "./issues-data"
import type { IssueChangeHandler } from "./use-issue-properties"

export type IssueMainProps = {
    issue: IssueData
    onChange: IssueChangeHandler
    error?: string
    references?: readonly ReferenceSource[]
    renderReference?: RenderReference
    upload?: UploadFile
    resolveFile?: ResolveFile
    children?: ReactNode
}

function useSavedText(saved: string) {
    const field = useRef<HTMLTextAreaElement>(null)
    const lastSaved = useRef(saved)

    useEffect(() => {
        if (field.current && field.current.value === lastSaved.current) field.current.value = saved
        lastSaved.current = saved
    }, [saved])

    return field
}

export const IssueMain = memo(function IssueMain({
    issue,
    onChange,
    error,
    references,
    renderReference,
    upload,
    resolveFile,
    children,
}: IssueMainProps) {
    const titleField = useSavedText(issue.title)

    return (
        <article className="mx-auto flex w-full max-w-3xl flex-col @2xl/main:px-10 px-4 pt-8 pb-12">
            <h2 className="sr-only">{issue.title}</h2>
            <textarea
                key={`${issue.issue_id}:title`}
                ref={titleField}
                aria-label="Issue title"
                defaultValue={issue.title}
                rows={1}
                maxLength={255}
                onBlur={(event) => {
                    const title = event.target.value.trim()
                    if (title && title !== issue.title) onChange({ title })
                    else event.target.value = issue.title
                }}
                onKeyDown={(event) => {
                    if (event.key !== "Enter" || event.nativeEvent.isComposing) return
                    event.preventDefault()
                    event.currentTarget.blur()
                    event.currentTarget
                        .closest("article")
                        ?.querySelector<HTMLElement>('[aria-label="Description"]')
                        ?.focus()
                }}
                className="field-sizing-content resize-none bg-transparent font-semibold text-fg-primary text-title outline-none"
            />
            <div className="mt-3">
                <DocumentEditor
                    key={issue.issue_id}
                    value={issue.description}
                    onCommit={(description) => description !== issue.description && onChange({ description })}
                    references={references}
                    renderReference={renderReference}
                    upload={upload}
                    resolveFile={resolveFile}
                    aria-label="Description"
                    placeholder="Add description…"
                />
            </div>
            {error && (
                <p role="alert" className="mt-2 text-error text-ui">
                    {error}
                </p>
            )}
            {children}
        </article>
    )
})

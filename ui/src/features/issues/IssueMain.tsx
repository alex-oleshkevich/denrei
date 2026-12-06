import { Textarea } from "@denrei/kit/components/ui/textarea"
import { memo, useEffect, useRef } from "react"
import type { IssueData } from "./issues-data"
import type { IssueChangeHandler } from "./use-issue-properties"

export type IssueMainProps = {
    issue: IssueData
    onChange: IssueChangeHandler
    error?: string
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

export const IssueMain = memo(function IssueMain({ issue, onChange, error }: IssueMainProps) {
    const titleField = useSavedText(issue.title)
    const descriptionField = useSavedText(issue.description)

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
                className="field-sizing-content resize-none bg-transparent font-semibold text-fg-primary text-title outline-none"
            />
            <Textarea
                key={`${issue.issue_id}:description`}
                ref={descriptionField}
                aria-label="Description"
                placeholder="Add description…"
                defaultValue={issue.description}
                maxLength={100000}
                onBlur={(event) => {
                    if (event.target.value !== issue.description) onChange({ description: event.target.value })
                }}
                className="field-sizing-content mt-3 min-h-40 resize-none border-0 bg-transparent px-0 shadow-none focus-visible:ring-0 dark:bg-transparent"
            />
            {error && (
                <p role="alert" className="mt-2 text-error text-ui">
                    {error}
                </p>
            )}
        </article>
    )
})

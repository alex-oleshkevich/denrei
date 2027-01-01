import {
    DocumentEditor,
    type ReferenceSource,
    type RenderReference,
    type ResolveFile,
    type UploadFile,
} from "@denrei/editor"
import { memo, type ReactNode } from "react"
import { useTextDraft, useTitleDraft } from "@/lib/use-text-draft"
import { DraftRecovery } from "./DraftRecovery"
import { type IssueData, TITLE_MAX_LENGTH } from "./issues-data"
import type { IssueChangeHandler } from "./use-issue-properties"

export type IssueMainProps = {
    issue: IssueData
    reload?: () => Promise<IssueData>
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
    reload,
    onChange,
    references,
    renderReference,
    upload,
    resolveFile,
    properties,
    children,
}: IssueMainProps) {
    const title = useTitleDraft(
        issue.title,
        (title) => onChange({ title }),
        async () => (await reload?.())?.title,
    )
    const description = useTextDraft(
        issue.description,
        (description) => onChange({ description }),
        async () => (await reload?.())?.description,
    )

    return (
        <article className="doc-column flex flex-col pt-8 pb-12 max-md:pt-4">
            <h2 className="sr-only">{issue.title}</h2>
            <textarea
                ref={title.ref}
                aria-label="Issue title"
                defaultValue={title.value}
                rows={1}
                maxLength={TITLE_MAX_LENGTH}
                onBlur={(event) => title.save(event.target)}
                onKeyDown={title.onKeyDown}
                className="field-sizing-content wrap-anywhere resize-none bg-transparent text-fg-primary text-doc-title outline-none max-md:text-doc-h2 supports-[field-sizing:content]:overflow-y-hidden"
            />
            <DraftRecovery field="title" recovery={title.recovery} />
            {properties && <div className="mt-3">{properties}</div>}
            <div className="mt-3">
                <DocumentEditor
                    value={description.value}
                    onCommit={description.commit}
                    references={references}
                    renderReference={renderReference}
                    upload={upload}
                    resolveFile={resolveFile}
                    aria-label="Description"
                    placeholder="Add description…"
                />
                <DraftRecovery field="description" recovery={description.recovery} />
            </div>
            {children}
        </article>
    )
})

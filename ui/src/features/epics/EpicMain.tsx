import { DocumentEditor, type ReferenceSource, type RenderReference } from "@denrei/editor"
import { HueDot } from "@denrei/kit/components/app/pills"
import { memo, type ReactNode } from "react"
import type { EpicChange, EpicData } from "@/features/issues"
import { DraftRecovery } from "@/features/issues/DraftRecovery"
import { useTextDraft, useTitleDraft } from "@/lib/use-text-draft"
import { EpicProgress } from "./EpicProgress"

const MAX_TITLE_LENGTH = 255

export type EpicMainProps = {
    epic: EpicData
    reload?: () => Promise<EpicData>
    onChange: (change: EpicChange) => void | Promise<void>
    references?: readonly ReferenceSource[]
    renderReference?: RenderReference
    children?: ReactNode
}

export const EpicMain = memo(function EpicMain({
    epic,
    reload,
    onChange,
    references,
    renderReference,
    children,
}: EpicMainProps) {
    const title = useTitleDraft(
        epic.title,
        (title) => onChange({ title }),
        async () => (await reload?.())?.title,
    )
    const description = useTextDraft(
        epic.description,
        (description) => onChange({ description }),
        async () => (await reload?.())?.description,
    )

    return (
        <article className="doc-column flex flex-col pt-8 pb-12 max-md:pt-4">
            <div className="flex items-start gap-2.5">
                <span className="flex h-[1.25em] items-center text-doc-title">
                    <HueDot hue={epic.hue} className="size-[0.6em]" />
                </span>
                <textarea
                    ref={title.ref}
                    aria-label="Epic title"
                    defaultValue={title.value}
                    rows={1}
                    maxLength={MAX_TITLE_LENGTH}
                    onBlur={(event) => title.save(event.target)}
                    onKeyDown={title.onKeyDown}
                    className="field-sizing-content wrap-anywhere min-w-0 flex-1 resize-none bg-transparent text-fg-primary text-doc-title outline-none"
                />
            </div>
            <DraftRecovery field="title" recovery={title.recovery} />
            <div className="mt-3">
                <DocumentEditor
                    value={description.value}
                    onCommit={description.commit}
                    aria-label="Description"
                    placeholder="Add description…"
                    references={references}
                    renderReference={renderReference}
                />
                <DraftRecovery field="description" recovery={description.recovery} />
            </div>
            <EpicProgress epic={epic} className="mt-6" />
            {children}
        </article>
    )
})

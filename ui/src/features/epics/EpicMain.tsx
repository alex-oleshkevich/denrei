import { DocumentEditor, type ReferenceSource, type RenderReference } from "@denrei/editor"
import { HueDot } from "@denrei/kit/components/app/pills"
import { memo, type ReactNode } from "react"
import type { EpicChange, EpicData } from "@/features/issues"
import { EpicProgress } from "./EpicProgress"

const MAX_TITLE_LENGTH = 255

export type EpicMainProps = {
    epic: EpicData
    onChange: (change: EpicChange) => void | Promise<void>
    references?: readonly ReferenceSource[]
    renderReference?: RenderReference
    children?: ReactNode
}

export const EpicMain = memo(function EpicMain({
    epic,
    onChange,
    references,
    renderReference,
    children,
}: EpicMainProps) {
    const saveTitle = (field: HTMLTextAreaElement) => {
        const title = field.value.trim()
        if (!title) field.value = epic.title
        else if (title !== epic.title) {
            Promise.resolve(onChange({ title })).catch(() => {
                field.value = epic.title
            })
        }
    }

    return (
        <article className="doc-column flex flex-col pt-8 pb-12">
            <div className="flex items-start gap-2.5">
                <span className="flex h-[1.25em] items-center text-doc-title">
                    <HueDot hue={epic.hue} className="size-[0.6em]" />
                </span>
                <textarea
                    key={`${epic.epic_id}:${epic.title}`}
                    aria-label="Epic title"
                    defaultValue={epic.title}
                    rows={1}
                    maxLength={MAX_TITLE_LENGTH}
                    onBlur={(event) => saveTitle(event.target)}
                    onKeyDown={(event) => {
                        if (event.key !== "Enter" || event.nativeEvent.isComposing) return
                        event.preventDefault()
                        event.currentTarget.blur()
                        event.currentTarget
                            .closest("article")
                            ?.querySelector<HTMLElement>('[aria-label="Description"]')
                            ?.focus()
                    }}
                    className="field-sizing-content wrap-anywhere min-w-0 flex-1 resize-none bg-transparent font-semibold text-fg-primary text-doc-title outline-none"
                />
            </div>
            <div className="mt-3">
                <DocumentEditor
                    key={epic.epic_id}
                    value={epic.description}
                    onCommit={(description) => description !== epic.description && onChange({ description })}
                    aria-label="Description"
                    placeholder="Add description…"
                    references={references}
                    renderReference={renderReference}
                />
            </div>
            <EpicProgress epic={epic} className="mt-6" />
            {children}
        </article>
    )
})

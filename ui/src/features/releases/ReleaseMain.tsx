import { DocumentEditor, type ReferenceSource, type RenderReference } from "@denrei/editor"
import { ProgressBar } from "@denrei/kit/components/app/progress-bar"
import { Button } from "@denrei/kit/components/ui/button"
import { Trash2 } from "lucide-react"
import { type ReactNode, useState } from "react"
import { ApiError } from "@/lib/api"
import type { ReleaseChange, ReleaseDetail } from "./releases-data"

const MAX_NAME_LENGTH = 255
const REFUSED = 422

export type ReleaseMainProps = {
    release: Pick<ReleaseDetail["release"], "release_id" | "version" | "name" | "release_notes" | "deleted_at">
    completed: number
    counted: number
    onChange: (change: ReleaseChange) => Promise<unknown>
    onRestore: () => void
    references?: readonly ReferenceSource[]
    renderReference?: RenderReference
    children?: ReactNode
}

export function ReleaseMain({
    release,
    completed,
    counted,
    onChange,
    onRestore,
    references,
    renderReference,
    children,
}: ReleaseMainProps) {
    const { release_id, version, name, release_notes } = release
    const isTrashed = release.deleted_at !== null
    const [unsavedNotes, setUnsavedNotes] = useState<string>()
    const notes = unsavedNotes ?? release_notes

    const saveName = (field: HTMLTextAreaElement) => {
        const next = field.value.trim() || null
        if (next === name) return
        onChange({ name: next }).catch(() => {
            field.value = name ?? ""
        })
    }

    return (
        <article className="doc-column flex flex-col pt-8 pb-12">
            {isTrashed && (
                <div className="mb-5 flex flex-wrap items-center gap-3 rounded-lg bg-band p-3 text-fg-secondary text-ui">
                    <Trash2 aria-hidden className="size-3.5 shrink-0 text-fg-tertiary" />
                    <p className="min-w-0 flex-1">This release is in the trash.</p>
                    <Button variant="outline" onClick={onRestore}>
                        Restore
                    </Button>
                </div>
            )}
            <div className="flex flex-wrap items-start gap-x-2 text-doc-title">
                <h1 className="wrap-anywhere text-fg-primary">
                    <span className="tabular tracking-normal">{version}</span>
                    {name && " ·"}
                </h1>
                {(name || !isTrashed) && (
                    <textarea
                        key={`${release_id}:${name}`}
                        aria-label="Release name"
                        placeholder="Add a name"
                        defaultValue={name ?? ""}
                        rows={1}
                        maxLength={MAX_NAME_LENGTH}
                        readOnly={isTrashed}
                        onBlur={(event) => saveName(event.target)}
                        onKeyDown={(event) => {
                            if (event.key !== "Enter" || event.nativeEvent.isComposing) return
                            event.preventDefault()
                            event.currentTarget.blur()
                        }}
                        className="field-sizing-content wrap-anywhere min-w-0 flex-1 basis-48 resize-none bg-transparent text-doc-title text-fg-primary outline-none placeholder:text-fg-tertiary"
                    />
                )}
            </div>
            <div className="mt-3">
                <DocumentEditor
                    key={release_id}
                    value={notes}
                    onCommit={(next) => {
                        if (next === notes) return
                        setUnsavedNotes(next)
                        const settle = () => setUnsavedNotes((current) => (current === next ? undefined : current))
                        onChange({ release_notes: next }).then(settle, (error) => {
                            // Text over the limit stays, so the person can shorten it.
                            if (!(error instanceof ApiError && error.status === REFUSED)) settle()
                        })
                    }}
                    editable={!isTrashed}
                    aria-label="Release notes"
                    placeholder="Describe what ships…"
                    references={references}
                    renderReference={renderReference}
                />
            </div>
            {!isTrashed && (
                <ProgressBar
                    className="mt-6"
                    value={completed}
                    max={counted}
                    label={`Progress of ${version}`}
                    valueText={
                        counted > 0 ? `${completed} of ${counted} issues completed` : "No issues count toward progress"
                    }
                />
            )}
            {children}
        </article>
    )
}

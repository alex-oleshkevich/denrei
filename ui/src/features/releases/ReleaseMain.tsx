import { DocumentEditor, type ReferenceSource, type RenderReference } from "@denrei/editor"
import { ProgressBar } from "@denrei/kit/components/app/progress-bar"
import { Button } from "@denrei/kit/components/ui/button"
import { Trash2 } from "lucide-react"
import type { ReactNode } from "react"
import { DraftRecovery } from "@/features/issues/DraftRecovery"
import { useTextDraft, useTitleDraft } from "@/lib/use-text-draft"
import type { ReleaseChange, ReleaseDetail } from "./releases-data"

const MAX_NAME_LENGTH = 255

export type ReleaseMainProps = {
    release: Pick<ReleaseDetail["release"], "release_id" | "version" | "name" | "release_notes" | "deleted_at">
    reload?: () => Promise<ReleaseDetail["release"] | undefined>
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
    reload,
    completed,
    counted,
    onChange,
    onRestore,
    references,
    renderReference,
    children,
}: ReleaseMainProps) {
    const { version, name, release_notes } = release
    const isTrashed = release.deleted_at !== null
    const nameField = useTitleDraft(
        name ?? "",
        (next) => onChange({ name: next || null }),
        async () => {
            const latest = await reload?.()
            return latest && (latest.name ?? "")
        },
        true,
    )
    const notes = useTextDraft(
        release_notes,
        (release_notes) => onChange({ release_notes }),
        async () => (await reload?.())?.release_notes,
    )

    return (
        <article className="doc-column flex flex-col pt-8 pb-12 max-md:pt-4">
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
                        ref={nameField.ref}
                        aria-label="Release name"
                        placeholder="Add a name"
                        defaultValue={nameField.value}
                        rows={1}
                        maxLength={MAX_NAME_LENGTH}
                        readOnly={isTrashed}
                        onBlur={(event) => nameField.save(event.target)}
                        onKeyDown={nameField.onKeyDown}
                        className="field-sizing-content wrap-anywhere min-w-0 flex-1 basis-48 resize-none bg-transparent text-doc-title text-fg-primary outline-none placeholder:text-fg-tertiary"
                    />
                )}
            </div>
            <DraftRecovery field="name" recovery={nameField.recovery} />
            <div className="mt-3">
                <DocumentEditor
                    value={notes.value}
                    onCommit={notes.commit}
                    editable={!isTrashed}
                    aria-label="Release notes"
                    placeholder="Describe what ships…"
                    references={references}
                    renderReference={renderReference}
                />
                <DraftRecovery field="release notes" recovery={notes.recovery} />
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

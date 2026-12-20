import { DocumentEditor } from "@denrei/editor"
import { SplitView } from "@denrei/kit/components/app/responsive"
import { Button } from "@denrei/kit/components/ui/button"
import { formatRunTime } from "@denrei/kit/lib/recurrence"
import { Link } from "@tanstack/react-router"
import { TriangleAlert } from "lucide-react"
import { memo } from "react"
import { LoopProperties, type LoopPropertiesProps } from "./LoopProperties"

const MAX_TITLE_LENGTH = 256

export type LoopOverviewProps = LoopPropertiesProps

export const LoopOverview = memo(function LoopOverview(props: LoopOverviewProps) {
    return (
        <SplitView
            asideLabel="Properties"
            asideFirstWhenStacked
            storageKey="denrei.loop.properties"
            main={<LoopMain {...props} />}
            aside={<LoopProperties {...props} />}
        />
    )
})

function LoopMain({ loop, workspace, timeZone, canEdit, errors, onChange }: LoopOverviewProps) {
    const lastRun = loop.last_run

    const saveTitle = (field: HTMLTextAreaElement) => {
        const title = field.value.trim()
        if (!title) field.value = loop.title
        else if (title !== loop.title) onChange({ title })
    }

    return (
        <article className="doc-column flex flex-col pt-8 pb-12">
            <textarea
                key={`${loop.loop_id}:${loop.title}`}
                aria-label="Loop title"
                defaultValue={loop.title}
                readOnly={!canEdit}
                rows={1}
                maxLength={MAX_TITLE_LENGTH}
                onBlur={(event) => saveTitle(event.target)}
                onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing) return
                    if (event.key === "Escape") {
                        event.currentTarget.value = loop.title
                        event.currentTarget.blur()
                    }
                    if (event.key !== "Enter") return
                    event.preventDefault()
                    event.currentTarget.blur()
                    event.currentTarget
                        .closest("article")
                        ?.querySelector<HTMLElement>('[aria-label="Description"]')
                        ?.focus()
                }}
                className="field-sizing-content wrap-anywhere min-w-0 resize-none bg-transparent font-semibold text-doc-title text-fg-primary outline-none"
            />
            {errors.title && (
                <p role="alert" className="text-error text-ui">
                    {errors.title}
                </p>
            )}
            <div className="mt-3">
                <DocumentEditor
                    key={`${loop.loop_id}:description`}
                    value={loop.description ?? ""}
                    editable={canEdit}
                    onCommit={(text) => text !== (loop.description ?? "") && onChange({ description: text || null })}
                    aria-label="Description"
                    placeholder={canEdit ? "Add description…" : undefined}
                />
                {errors.description && (
                    <p role="alert" className="text-error text-ui">
                        {errors.description}
                    </p>
                )}
            </div>

            {lastRun?.status === "error" && (
                <div
                    role="alert"
                    className="mt-6 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-card bg-settings-card px-3 py-2 text-ui shadow-settings-card"
                >
                    <TriangleAlert aria-hidden className="size-4 shrink-0 text-error" />
                    <span className="min-w-0 flex-1 text-fg-secondary">
                        <span className="font-medium text-error">Last run failed</span> on{" "}
                        {formatRunTime(new Date(lastRun.started_at), timeZone)}
                    </span>
                    <Button
                        variant="ghost"
                        nativeButton={false}
                        render={
                            <Link
                                to="/$workspace/sessions/$session_id"
                                params={{ workspace, session_id: lastRun.session_id }}
                            />
                        }
                    >
                        Open the run
                    </Button>
                </div>
            )}

            <h2 className="mt-8 mb-2 font-medium text-fg-secondary text-ui">Instructions</h2>
            <DocumentEditor
                key={`${loop.loop_id}:instructions`}
                value={loop.instructions}
                editable={canEdit}
                onCommit={(instructions) => instructions !== loop.instructions && onChange({ instructions })}
                placeholder="Tell the agent what to do on each run…"
                minHeight="8rem"
                aria-label="Instructions"
            />
            {errors.instructions && (
                <p role="alert" className="text-error text-ui">
                    {errors.instructions}
                </p>
            )}
        </article>
    )
}

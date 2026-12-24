import { DocumentEditor } from "@denrei/editor"
import { Person } from "@denrei/kit/components/app/people"
import { SplitView } from "@denrei/kit/components/app/responsive"
import { Button } from "@denrei/kit/components/ui/button"
import { FieldError } from "@denrei/kit/components/ui/field"
import { describeRecurrence, formatRunTime, fromRRule } from "@denrei/kit/lib/recurrence"
import { useSavedText } from "@denrei/kit/lib/use-saved-text"
import { Link } from "@tanstack/react-router"
import { TriangleAlert } from "lucide-react"
import { memo, useEffect, useRef } from "react"
import type { LoopPickerKind } from "@/commands"
import { type PickerStore, usePickerOpen, usePickerSheet } from "@/features/issues"
import { agentPerson } from "@/features/sessions"
import { LoopProperties, type LoopPropertiesProps } from "./LoopProperties"

const MAX_TITLE_LENGTH = 256
const AVATAR_SIZE = 16

export type LoopOverviewProps = Omit<LoopPropertiesProps, "open" | "onOpenChange"> & {
    pickers: PickerStore<LoopPickerKind>
}

export const LoopOverview = memo(function LoopOverview(props: LoopOverviewProps) {
    const { enabled, agent, recurrence } = props.loop
    const [isAsideOpen, setAsideOpen] = usePickerSheet(props.pickers)
    return (
        <SplitView
            asideLabel="Properties"
            asideFirstWhenStacked
            asideOpen={isAsideOpen}
            onAsideOpenChange={setAsideOpen}
            storageKey="denrei.loop.properties"
            asideSummary={
                <>
                    <span>{enabled ? "On" : "Off"}</span>
                    <Person person={agent ? agentPerson(agent.user_id, agent.name) : undefined} size={AVATAR_SIZE} />
                    <span className="truncate">{describeRecurrence(fromRRule(recurrence))}</span>
                </>
            }
            main={<LoopMain {...props} />}
            aside={<LoopAside {...props} />}
        />
    )
})

const LoopAside = memo(function LoopAside({ pickers, ...props }: LoopOverviewProps) {
    const { open, openChange } = usePickerOpen(pickers)
    return <LoopProperties {...props} open={open} onOpenChange={openChange} />
})

const LoopMain = memo(function LoopMain({ loop, workspace, timeZone, canEdit, errors, onChange }: LoopOverviewProps) {
    const lastRun = loop.last_run
    const titleField = useSavedText(loop.title)

    const sentTitle = useRef(loop.title)
    useEffect(() => {
        sentTitle.current = loop.title
    }, [loop.title])

    const saveTitle = (field: HTMLTextAreaElement) => {
        const title = field.value.trim()
        if (!title) field.value = sentTitle.current
        else if (title !== sentTitle.current) {
            field.value = title
            const previous = sentTitle.current
            sentTitle.current = title
            void onChange({ title }).then((isKept) => {
                if (isKept || sentTitle.current !== title) return
                sentTitle.current = previous
                field.value = previous
            })
        }
    }

    // biome-ignore lint/correctness/useExhaustiveDependencies: flush the pending title when the loop changes or the page unmounts
    useEffect(() => {
        const field = titleField.current
        return () => {
            if (field) saveTitle(field)
        }
    }, [loop.loop_id])

    return (
        <article className="doc-column flex flex-col pt-8 pb-12 max-md:pt-4">
            <textarea
                key={`${loop.loop_id}:title`}
                ref={titleField}
                aria-label="Loop title"
                defaultValue={loop.title}
                readOnly={!canEdit}
                rows={1}
                maxLength={MAX_TITLE_LENGTH}
                onBlur={(event) => saveTitle(event.target)}
                onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing) return
                    if (event.key === "Escape") {
                        event.currentTarget.value = sentTitle.current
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
                className="field-sizing-content wrap-anywhere min-w-0 resize-none bg-transparent text-doc-title text-fg-primary outline-none"
            />
            <FieldError>{errors.title}</FieldError>
            <div className="mt-3">
                <DocumentEditor
                    key={`${loop.loop_id}:description`}
                    value={loop.description ?? ""}
                    editable={canEdit}
                    onCommit={(text) => onChange({ description: text || null })}
                    aria-label="Description"
                    placeholder={canEdit ? "Add description…" : undefined}
                />
                <FieldError>{errors.description}</FieldError>
            </div>

            {lastRun?.status === "error" && (
                <div
                    role="alert"
                    className="mt-6 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-card bg-settings-card px-3 py-2 text-ui shadow-settings-card"
                >
                    <TriangleAlert aria-hidden className="size-4 shrink-0 text-error" />
                    <span className="min-w-0 flex-1 text-fg-secondary">
                        <span className="font-medium text-error">Last run failed</span>
                        {timeZone && ` on ${formatRunTime(new Date(lastRun.started_at), timeZone)}`}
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
                onCommit={(instructions) => onChange({ instructions })}
                placeholder="Tell the agent what to do on each run…"
                minHeight="8rem"
                aria-label="Instructions"
            />
            <FieldError>{errors.instructions}</FieldError>
        </article>
    )
})

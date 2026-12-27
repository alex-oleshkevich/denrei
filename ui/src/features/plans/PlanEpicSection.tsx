import { DocumentEditor, RichTextView } from "@denrei/editor"
import { EditableText } from "@denrei/kit/components/app/editable-text"
import { HueDot } from "@denrei/kit/components/app/pills"
import { Link } from "@tanstack/react-router"
import { memo } from "react"
import { focusHead, type GetItemCommands, PlanItemHead, PlanItemMenu } from "./PlanItemHead"
import { PLAN_TITLE_MAX_LENGTH } from "./PlanRow"
import type { PlanEpic, PlanItemChange } from "./plans-data"

export type PlanEpicSectionProps = {
    workspace: string
    epic: PlanEpic
    /** Issues were created into its epic, so the plan changes nothing about it. */
    isReadOnly?: boolean
    onChange: (plan_item_id: string, change: PlanItemChange) => void
    getCommands: GetItemCommands
}

/** The title and description of one epic. A linked epic shows the real one's text and links to it. */
export const PlanEpicSection = memo(function PlanEpicSection({
    workspace,
    epic: { plan_item_id, title, description, epic },
    isReadOnly,
    onChange,
    getCommands,
}: PlanEpicSectionProps) {
    const heading = (
        <h3 className="flex min-w-0 flex-1 font-semibold text-heading">
            {epic ? (
                <span className="flex min-w-0 items-center gap-2 py-1.5 text-fg-primary max-md:py-2.5">
                    <HueDot hue={epic.hue} />
                    <Link
                        to="/$workspace/projects/$key/epics/$epic_id"
                        params={{ workspace, key: epic.project_key, epic_id: epic.epic_id }}
                        className="wrap-anywhere min-w-0 hover:underline"
                    >
                        {title}
                    </Link>
                </span>
            ) : (
                <EditableText
                    aria-label="Epic title"
                    value={title}
                    maxLength={PLAN_TITLE_MAX_LENGTH}
                    onSave={(next) => onChange(plan_item_id, { title: next })}
                    onDone={focusHead}
                    className="-mx-1.5 px-1.5 py-1.5 max-md:py-2.5"
                />
            )}
        </h3>
    )

    return (
        <>
            {isReadOnly ? (
                heading
            ) : (
                <PlanItemHead
                    plan_item_id={plan_item_id}
                    getCommands={getCommands}
                    className="-mx-2 items-start gap-2 px-2"
                >
                    {heading}
                    <PlanItemMenu
                        plan_item_id={plan_item_id}
                        itemTitle={title}
                        getCommands={getCommands}
                        className="md:mt-1"
                    />
                </PlanItemHead>
            )}
            {epic ? (
                description && <RichTextView markdown={description} />
            ) : (
                <DocumentEditor
                    value={description}
                    onCommit={(next) => next !== description && onChange(plan_item_id, { description: next })}
                    handles={false}
                    aria-label="Epic description"
                    placeholder="Add description…"
                />
            )}
        </>
    )
})

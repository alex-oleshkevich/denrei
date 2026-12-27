import { EditableText } from "@denrei/kit/components/app/editable-text"
import { InitialMark } from "@denrei/kit/components/app/initial-mark"
import { useEffect, useRef } from "react"
import { PlanOutline, type PlanOutlineHandle } from "./PlanOutline"
import { PLAN_TITLE_MAX_LENGTH } from "./PlanRow"
import { PlanStatus } from "./PlanStatus"
import type { PlanPaneProps } from "./plan-pane"

export type OutlineField = "title" | "epic"

export type OutlinePaneProps = Pick<PlanPaneProps, "workspace" | "plan" | "onAdd" | "onChange" | "onRemove"> & {
    onRename: (title: string) => void
    /** The field a command asked for, perhaps from another tab. */
    focusField: OutlineField | undefined
    onFieldFocused: () => void
}

export function OutlinePane({ plan, onRename, focusField, onFieldFocused, ...outlineProps }: OutlinePaneProps) {
    const title = useRef<HTMLTextAreaElement>(null)
    const outline = useRef<PlanOutlineHandle>(null)

    useEffect(() => {
        if (!focusField) return
        if (focusField === "epic") outline.current?.focusNewEpic()
        else {
            title.current?.focus()
            title.current?.select()
        }
        onFieldFocused()
    }, [focusField, onFieldFocused])

    return (
        <>
            <div className="doc-column flex items-baseline gap-3 pt-8 max-md:pt-4">
                <EditableText
                    ref={title}
                    aria-label="Plan title"
                    value={plan.title}
                    maxLength={PLAN_TITLE_MAX_LENGTH}
                    onSave={onRename}
                    className="-mx-1.5 px-1.5 text-doc-title"
                />
                {plan.is_created && <PlanStatus isCreated />}
            </div>
            {plan.project && (
                <p className="doc-column flex items-center gap-1.5 pt-1 text-fg-secondary text-ui">
                    <InitialMark name={plan.project.name} hue={plan.project.hue} />
                    <span className="truncate">{plan.project.name}</span>
                </p>
            )}
            <PlanOutline ref={outline} plan={plan} {...outlineProps} />
        </>
    )
}

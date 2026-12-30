import { DocumentEditor } from "@denrei/editor"
import { AddField } from "@denrei/kit/components/app/add-field"
import { EditableText } from "@denrei/kit/components/app/editable-text"
import { PickerList, type PickerOption, PickerPopover } from "@denrei/kit/components/app/pickers"
import { Chip, PillList } from "@denrei/kit/components/app/pills"
import { Button } from "@denrei/kit/components/ui/button"
import { Circle, ListOrdered, X } from "lucide-react"
import { type FocusEvent, type ReactNode, useMemo, useState } from "react"
import { commandActions, commandIdsOf, OVERLAY_SELECTOR, usePageCommandContext } from "@/commands"
import { isRealLink, waitingFor } from "./plan-order"
import type { CriterionEdit, PlanIssue, PlanItemChange, PlanView } from "./plans-data"

const CRITERION_MAX_LENGTH = 500
const CRITERION_COMMAND_IDS = commandIdsOf("planCriterion")

type SectionProps = { title: string; children: ReactNode }

function Section({ title, children }: SectionProps) {
    return (
        <section aria-label={title}>
            <h4 className="mb-1 font-medium text-fg-tertiary text-meta">{title}</h4>
            {children}
        </section>
    )
}

/** A field with text that is not saved yet. `text` is what the person saw when they started to type. */
type Held = { text: string; at: number; isSaving: boolean }

type CriteriaProps = { criteria: readonly string[]; onChange: (criterion: CriterionEdit) => unknown }

function Criteria({ criteria, onChange }: CriteriaProps) {
    const [held, setHeld] = useState<readonly Held[]>([])
    const [focused, setFocused] = useState<string>()

    const hold = (text: string, at: number) =>
        setHeld((current) =>
            current.some((other) => other.text === text) ? current : [...current, { text, at, isSaving: false }],
        )
    const release = (text: string) => setHeld((current) => current.filter((other) => other.text !== text))
    const setSaving = (text: string, isSaving: boolean) =>
        setHeld((current) => current.map((other) => (other.text === text ? { ...other, isSaving } : other)))

    const save = async (was: string, text: string) => {
        setSaving(was, true)
        if ((await onChange({ was, text })) === false) setSaving(was, false)
        else release(was)
    }
    const remove = (was: string) => {
        setFocused(undefined)
        release(was)
        void onChange({ was })
    }
    const removeActions = (text: string) =>
        commandActions(CRITERION_COMMAND_IDS, { planCriterion: { remove: () => remove(text) } })

    usePageCommandContext(focused === undefined ? {} : { planCriterion: { remove: () => remove(focused) } })

    const leave = ({ relatedTarget }: FocusEvent) => {
        // ⌘K keeps the criterion that opened it.
        if (!relatedTarget?.closest(OVERLAY_SELECTOR)) setFocused(undefined)
    }

    // A criterion that somebody else changed while the person types stays, with their text in its field.
    const rows = [...criteria]
    for (const { text, at, isSaving } of held) if (!isSaving && !rows.includes(text)) rows.splice(at, 0, text)
    const seen = new Map<string, number>()

    return (
        <>
            {rows.map((text, index) => {
                const count = seen.get(text) ?? 0
                seen.set(text, count + 1)
                return (
                    <div key={`${count}:${text}`} className="group/criterion flex items-start gap-2 text-ui">
                        <Circle aria-hidden className="mt-2 size-3.5 shrink-0 text-fg-quaternary max-md:mt-3.5" />
                        <EditableText
                            aria-label="Criterion"
                            value={text}
                            maxLength={CRITERION_MAX_LENGTH}
                            onFocus={() => setFocused(text)}
                            onInput={() => hold(text, index)}
                            onSave={(next) => void save(text, next)}
                            onBlur={(event) => {
                                if (event.target.value === text) release(text)
                                leave(event)
                            }}
                            className="-mx-1.5 px-1.5 py-1 max-md:py-2.5"
                        />
                        {removeActions(text).map(
                            (action) =>
                                "onSelect" in action && (
                                    <Button
                                        key={action.id}
                                        variant="ghost"
                                        size="icon-sm"
                                        aria-label={`Remove criterion ${text}`}
                                        title="Remove"
                                        onFocus={() => setFocused(text)}
                                        onBlur={leave}
                                        onClick={action.onSelect}
                                        className="ml-auto text-fg-tertiary pointer-fine:opacity-0 focus-visible:opacity-100 group-focus-within/criterion:opacity-100 group-hover/criterion:opacity-100"
                                    >
                                        <X />
                                    </Button>
                                ),
                        )}
                    </div>
                )
            })}
            <AddField
                label="Add a criterion"
                maxLength={CRITERION_MAX_LENGTH}
                onAdd={(text) => void onChange({ text })}
                className="-mx-1.5 px-1.5"
            />
        </>
    )
}

type BlockersProps = { issue: PlanIssue; plan: PlanView; onChange: (blocked_by: string[]) => void }

function Blockers({ issue, plan, onChange }: BlockersProps) {
    const [isOpen, setOpen] = useState(false)
    const { blocked_by } = issue
    const blockers = plan.issues.filter(({ plan_item_id }) => blocked_by.includes(plan_item_id))
    const options = useMemo<PickerOption[]>(() => {
        const waiting = waitingFor(plan.issues, issue.plan_item_id)
        return plan.epics.flatMap((epic) =>
            plan.issues
                .filter(
                    (other) =>
                        other.epic_item_id === epic.plan_item_id &&
                        !waiting.has(other.plan_item_id) &&
                        !isRealLink(other, issue),
                )
                .map((other) => ({ value: other.plan_item_id, label: other.title, group: epic.title })),
        )
    }, [plan, issue])

    return (
        <div className="flex flex-wrap items-center gap-1.5">
            {blockers.length > 0 && (
                <PillList
                    items={blockers.map(({ plan_item_id, title }) => ({ key: plan_item_id, text: title, title }))}
                    className="min-w-0"
                />
            )}
            <PickerPopover
                trigger={<Chip icon={<ListOrdered />} label="Choose issues" />}
                open={isOpen}
                onOpenChange={setOpen}
                title="Do this after"
            >
                <PickerList
                    options={options}
                    isSelected={(id) => blocked_by.includes(id)}
                    onSelect={(id) =>
                        onChange(
                            blocked_by.includes(id) ? blocked_by.filter((other) => other !== id) : [...blocked_by, id],
                        )
                    }
                    placeholder="Do this after…"
                    emptyText="No other issue to wait for"
                />
            </PickerPopover>
        </div>
    )
}

export type PlanIssueDetailsProps = {
    issue: PlanIssue
    plan: PlanView
    onChange: (change: PlanItemChange) => unknown
}

/** Of a created issue only the drafts it waits for: the rest changes on the issue. */
export function PlanIssueDetails({ issue, plan, onChange }: PlanIssueDetailsProps) {
    return (
        <div className="flex flex-col gap-4 pt-1 pr-2 pb-4 pl-9">
            {!issue.issue && (
                <>
                    <DocumentEditor
                        value={issue.description}
                        onCommit={(description) => description !== issue.description && onChange({ description })}
                        handles={false}
                        aria-label="Description"
                        placeholder="Add description…"
                    />
                    <Section title="Acceptance criteria">
                        <Criteria criteria={issue.criteria} onChange={(criterion) => onChange({ criterion })} />
                    </Section>
                </>
            )}
            <Section title="Do this after">
                <Blockers issue={issue} plan={plan} onChange={(blocked_by) => onChange({ blocked_by })} />
            </Section>
        </div>
    )
}

import { DocumentEditor } from "@denrei/editor"
import { AddField } from "@denrei/kit/components/app/add-field"
import { EditableText } from "@denrei/kit/components/app/editable-text"
import { PickerList, type PickerOption, PickerPopover } from "@denrei/kit/components/app/pickers"
import { Chip, PillList } from "@denrei/kit/components/app/pills"
import { Button } from "@denrei/kit/components/ui/button"
import { Circle, ListOrdered, X } from "lucide-react"
import { type ReactNode, useMemo, useState } from "react"
import { waitingFor } from "./plan-order"
import type { PlanIssue, PlanItemChange, PlanView } from "./plans-data"

const CRITERION_MAX_LENGTH = 500

type SectionProps = { title: string; children: ReactNode }

function Section({ title, children }: SectionProps) {
    return (
        <section aria-label={title}>
            <h4 className="mb-1 font-medium text-fg-tertiary text-meta">{title}</h4>
            {children}
        </section>
    )
}

type CriteriaProps = { criteria: readonly string[]; onChange: (criteria: string[]) => void }

function Criteria({ criteria, onChange }: CriteriaProps) {
    return (
        <>
            {criteria.map((text, index) => (
                <div
                    // biome-ignore lint/suspicious/noArrayIndexKey: two criteria may have the same text
                    key={index}
                    className="group/criterion flex items-start gap-2 text-ui"
                >
                    <Circle aria-hidden className="mt-2 size-3.5 shrink-0 text-fg-quaternary max-md:mt-3.5" />
                    <EditableText
                        aria-label="Criterion"
                        value={text}
                        maxLength={CRITERION_MAX_LENGTH}
                        onSave={(next) => onChange(criteria.map((other, at) => (at === index ? next : other)))}
                        className="-mx-1.5 px-1.5 py-1 max-md:py-2.5"
                    />
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Remove criterion ${text}`}
                        title="Remove"
                        onClick={() => onChange(criteria.filter((_, at) => at !== index))}
                        className="ml-auto text-fg-tertiary pointer-fine:opacity-0 focus-visible:opacity-100 group-focus-within/criterion:opacity-100 group-hover/criterion:opacity-100"
                    >
                        <X />
                    </Button>
                </div>
            ))}
            <AddField
                label="Add a criterion"
                maxLength={CRITERION_MAX_LENGTH}
                onAdd={(text) => onChange([...criteria, text])}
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
                .filter((other) => other.epic_item_id === epic.plan_item_id && !waiting.has(other.plan_item_id))
                .map((other) => ({ value: other.plan_item_id, label: other.title, group: epic.title })),
        )
    }, [plan, issue.plan_item_id])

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
    onChange: (change: PlanItemChange) => void
}

export function PlanIssueDetails({ issue, plan, onChange }: PlanIssueDetailsProps) {
    return (
        <div className="flex flex-col gap-4 pt-1 pr-2 pb-4 pl-9">
            <DocumentEditor
                value={issue.description}
                onCommit={(description) => description !== issue.description && onChange({ description })}
                handles={false}
                aria-label="Description"
                placeholder="Add description…"
            />
            <Section title="Acceptance criteria">
                <Criteria criteria={issue.criteria} onChange={(criteria) => onChange({ criteria })} />
            </Section>
            <Section title="Do this after">
                <Blockers issue={issue} plan={plan} onChange={(blocked_by) => onChange({ blocked_by })} />
            </Section>
        </div>
    )
}

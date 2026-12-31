import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { useRef, useState } from "react"
import type { PlanIssue } from "../../plans-data"
import type { Mockup } from "../design-types"
import { matchesMockup, mockupCriterion, suggestedIssues } from "./approval"
import type { ApprovedDrafts } from "./mockup-cache"

const DIALOG_WIDTH_PX = 520

export type ApproveDialogProps = {
    mockup: Pick<Mockup, "key" | "name" | "plan">
    issues: readonly PlanIssue[]
    /** Resolves to nothing when it did not go through. */
    onApprove: (drafts: ApprovedDrafts) => Promise<unknown>
    onClose: () => void
}

/** Each chosen draft issue gets a criterion that names the mockup, so whoever builds it knows what to match. */
export function ApproveDialog({ mockup, issues, onApprove, onClose }: ApproveDialogProps) {
    const key = mockup.key ?? ""
    const drafts = issues.filter(({ issue }) => issue === null)
    const [chosen, setChosen] = useState<ReadonlySet<string>>(
        () => new Set(suggestedIssues(drafts, { key, name: mockup.name })),
    )
    const [isSaving, setSaving] = useState(false)
    const approveButton = useRef<HTMLButtonElement>(null)

    const toggle = (plan_item_id: string) => {
        const next = new Set(chosen)
        if (!next.delete(plan_item_id)) next.add(plan_item_id)
        setChosen(next)
    }

    const approve = async () => {
        if (isSaving) return
        setSaving(true)
        const named = drafts.filter((issue) => matchesMockup(issue, key)).map(({ plan_item_id }) => plan_item_id)
        const isSaved = await onApprove({
            draft_ids: drafts.map(({ plan_item_id }) => plan_item_id).filter((id) => chosen.has(id)),
            dropped_ids: named.filter((id) => !chosen.has(id)),
        })
        if (!isSaved) return setSaving(false)
        onClose()
    }

    return (
        <DialogShell
            open
            onOpenChange={(open) => !open && onClose()}
            crumb={`${key} ${mockup.name}`}
            title="Approve"
            description="Agents build this version. Later changes wait until you approve again."
            width={DIALOG_WIDTH_PX}
            initialFocus={approveButton}
            onSubmit={() => void approve()}
            primary={{ label: isSaving ? "Approving…" : "Approve", ref: approveButton }}
        >
            {drafts.length > 0 ? (
                <fieldset>
                    <legend className="mb-1.5 font-medium text-fg-primary text-ui">Issues that must match it</legend>
                    {drafts.map(({ plan_item_id, title }) => (
                        <label
                            key={plan_item_id}
                            className="press-row -mx-2 flex cursor-pointer items-start gap-2.5 rounded-md px-2 py-1.5 text-ui hover:bg-hover max-md:min-h-touch max-md:items-center"
                        >
                            <input
                                type="checkbox"
                                data-row-target=""
                                className="size-4 md:mt-0.5 shrink-0 accent-brand"
                                checked={chosen.has(plan_item_id)}
                                onChange={() => toggle(plan_item_id)}
                            />
                            <span className="wrap-anywhere min-w-0">{title || "Untitled issue"}</span>
                        </label>
                    ))}
                    <p className="mt-2 text-fg-tertiary text-meta">
                        Each one gets the criterion <span className="whitespace-nowrap">“{mockupCriterion(key)}”.</span>
                    </p>
                </fieldset>
            ) : (
                <p className="text-fg-tertiary text-ui">
                    {mockup.plan
                        ? "The plan has no draft issues, so no issue changes."
                        : "This mockup is not in a plan, so no issue changes."}
                </p>
            )}
        </DialogShell>
    )
}

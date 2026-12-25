import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { Field, inputClass } from "@denrei/kit/components/app/settings/controls"
import { cn } from "@denrei/kit/lib/utils"
import { useRef } from "react"

const DIALOG_WIDTH_PX = 480
const MAX_REASON_LENGTH = 500

export type LateFixDialogProps = {
    issue: { issue_key?: string; title: string }
    releaseLabel: string
    statusName: string
    hasOpenSubIssues?: boolean
    isSaving?: boolean
    error?: string
    onAdd: (reason: string | null) => void
    onClose: () => void
}

export function LateFixDialog({
    issue,
    releaseLabel,
    statusName,
    hasOpenSubIssues,
    isSaving,
    error,
    onAdd,
    onClose,
}: LateFixDialogProps) {
    const reasonRef = useRef<HTMLTextAreaElement>(null)

    return (
        <DialogShell
            open
            onOpenChange={(open) => !open && onClose()}
            title="Add a late fix"
            description={
                <>
                    {releaseLabel} is in {statusName}, so its scope is locked. Add{" "}
                    <span className="text-fg-primary">
                        {issue.issue_key} {issue.title}
                    </span>
                    {hasOpenSubIssues && " and its open sub-issues"} anyway?
                </>
            }
            width={DIALOG_WIDTH_PX}
            onSubmit={() => onAdd(reasonRef.current?.value.trim() || null)}
            footerStart={
                error && (
                    <p role="alert" className="wrap-anywhere min-w-0 text-error text-meta">
                        {error}
                    </p>
                )
            }
            primary={{ label: isSaving ? "Adding…" : "Add", disabled: isSaving }}
            initialFocus={reasonRef}
        >
            <Field label="Reason (optional)">
                <textarea
                    ref={reasonRef}
                    rows={3}
                    maxLength={MAX_REASON_LENGTH}
                    readOnly={isSaving}
                    placeholder="Why it cannot wait for the next release"
                    className={cn(inputClass, "h-auto resize-none py-1.5")}
                />
            </Field>
        </DialogShell>
    )
}

import { DateField } from "@denrei/kit/components/app/date-field"
import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { apiFormErrors } from "@denrei/kit/components/app/form"
import { FieldError } from "@denrei/kit/components/ui/field"
import { localToday } from "@denrei/kit/lib/dates"
import { TriangleAlert } from "lucide-react"
import { useRef, useState } from "react"
import { type ReadinessReason, ReadinessReasons, type ReleaseData, releaseLabel } from "./release-parts"

const DIALOG_WIDTH_PX = 480

export type ReleaseDialogProps = {
    release: Pick<ReleaseData, "version" | "name">
    reasons: readonly ReadinessReason[]
    isPending?: boolean
    /** The reasons are still loading, so a release now would skip the warning. */
    isChecking?: boolean
    /** The failed release request, if any. */
    error?: Error | null
    onOpenChange: (open: boolean) => void
    onRelease: (released_on: string) => void
}

export function ReleaseDialog({
    release,
    reasons,
    isPending,
    isChecking,
    error,
    onOpenChange,
    onRelease,
}: ReleaseDialogProps) {
    const [releasedOn, setReleasedOn] = useState(localToday)
    const releaseRef = useRef<HTMLButtonElement>(null)
    const errors = apiFormErrors(error, ["released_on"])

    return (
        <DialogShell
            open
            onOpenChange={onOpenChange}
            title={`Release ${releaseLabel(release)}`}
            width={DIALOG_WIDTH_PX}
            onSubmit={() => !isChecking && onRelease(releasedOn)}
            primary={{ label: isPending ? "Releasing…" : "Release", disabled: isPending, ref: releaseRef }}
            initialFocus={releaseRef}
        >
            <DateField
                label="Release date"
                value={releasedOn}
                onChange={(day) => setReleasedOn(day ?? localToday())}
                clearLabel="Reset to today"
                error={errors.fields.released_on}
            />
            {isChecking && (
                <p role="status" className="text-fg-tertiary text-meta">
                    Checking readiness…
                </p>
            )}
            {reasons.length > 0 && (
                <div className="flex flex-col gap-2 rounded-lg bg-band p-3">
                    <p className="flex items-center gap-2 font-medium text-fg-primary text-ui">
                        <TriangleAlert aria-hidden className="size-3.5 shrink-0 text-hue-amber-solid" />
                        This release is not ready. You can still release it.
                    </p>
                    <ReadinessReasons reasons={reasons} plain />
                </div>
            )}
            {errors.form && <FieldError className="text-meta">{errors.form}</FieldError>}
        </DialogShell>
    )
}

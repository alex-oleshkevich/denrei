import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { DatePicker } from "@denrei/kit/components/app/pickers"
import { Chip } from "@denrei/kit/components/app/pills"
import { Field } from "@denrei/kit/components/app/settings/controls"
import { FieldError } from "@denrei/kit/components/ui/field"
import { CalendarDays, TriangleAlert } from "lucide-react"
import { useState } from "react"
import { formatDay, localToday } from "@/lib/dates"
import { type ReadinessReason, ReadinessReasons, type ReleaseData, releaseLabel } from "./release-parts"

const DIALOG_WIDTH_PX = 480

export type ReleaseDialogProps = {
    release: Pick<ReleaseData, "version" | "name">
    reasons: readonly ReadinessReason[]
    isPending?: boolean
    error?: string
    onOpenChange: (open: boolean) => void
    onRelease: (released_on: string) => void
}

export function ReleaseDialog({ release, reasons, isPending, error, onOpenChange, onRelease }: ReleaseDialogProps) {
    const [releasedOn, setReleasedOn] = useState(localToday)

    return (
        <DialogShell
            open
            onOpenChange={onOpenChange}
            title={`Release ${releaseLabel(release)}`}
            width={DIALOG_WIDTH_PX}
            onSubmit={() => onRelease(releasedOn)}
            primary={{ label: isPending ? "Releasing…" : "Release", disabled: isPending }}
        >
            <Field label="Release date" group>
                <DatePicker
                    value={releasedOn}
                    onChange={(day) => setReleasedOn(day ?? localToday())}
                    clearLabel="Reset to today"
                >
                    <Chip icon={<CalendarDays />} label={formatDay(releasedOn)} className="self-start" />
                </DatePicker>
            </Field>
            {reasons.length > 0 && (
                <div className="flex flex-col gap-2 rounded-lg bg-band p-3">
                    <p className="flex items-center gap-2 font-medium text-fg-primary text-ui">
                        <TriangleAlert aria-hidden className="size-3.5 shrink-0 text-hue-amber-solid" />
                        This release is not ready. You can still release it.
                    </p>
                    <ReadinessReasons reasons={reasons} />
                </div>
            )}
            {error && <FieldError className="text-error text-meta">{error}</FieldError>}
        </DialogShell>
    )
}

import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { DatePicker } from "@denrei/kit/components/app/pickers"
import { Chip } from "@denrei/kit/components/app/pills"
import { CalendarDays, CircleAlert, TriangleAlert } from "lucide-react"
import { useId, useState } from "react"
import {
    formatReleaseDate,
    formatReleaseLabel,
    ReadinessReasonList,
    type ReleaseReadinessData,
    todayIso,
} from "./releases-data"

const DIALOG_WIDTH_PX = 480

export type ReleaseDialogProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    version: string
    name: string | null
    readiness: ReleaseReadinessData
    defaultDate?: string
    isSubmitting?: boolean
    error?: string
    onConfirm: (date: string) => void
}

export function ReleaseDialog({
    open,
    onOpenChange,
    version,
    name,
    readiness,
    defaultDate,
    isSubmitting,
    error,
    onConfirm,
}: ReleaseDialogProps) {
    const labelId = useId()
    const [date, setDate] = useState(() => defaultDate ?? todayIso())
    const isNotReady = readiness.reasons.length > 0

    return (
        <DialogShell
            open={open}
            onOpenChange={onOpenChange}
            title={`Release ${formatReleaseLabel({ version, name })}`}
            width={DIALOG_WIDTH_PX}
            onSubmit={() => {
                if (date && !isSubmitting) onConfirm(date)
            }}
            primary={{
                label: isSubmitting ? "Releasing…" : "Release",
                disabled: !date || isSubmitting,
            }}
        >
            <div className="flex flex-col gap-1.5">
                <span id={labelId} className="font-medium text-fg-secondary text-meta">
                    Release date
                </span>
                <DatePicker
                    value={date || undefined}
                    onChange={(next) => setDate(next ?? todayIso())}
                    clearLabel="Reset to today"
                >
                    <Chip
                        aria-labelledby={labelId}
                        icon={<CalendarDays />}
                        label={date ? formatReleaseDate(date) : "Select date"}
                    />
                </DatePicker>
            </div>
            {isNotReady && (
                <div
                    role="status"
                    className="flex flex-col gap-2 rounded-lg border border-line-secondary bg-band px-3 py-2.5"
                >
                    <div className="flex items-start gap-2 font-medium text-fg-primary text-ui">
                        <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-hue-amber-solid" />
                        <span>This release is not ready. You can still release it.</span>
                    </div>
                    <ReadinessReasonList reasons={readiness.reasons} />
                </div>
            )}
            {readiness.past_target_date && (
                <div className="flex items-center gap-2 text-fg-secondary text-meta">
                    <TriangleAlert aria-hidden className="size-3.5 shrink-0 text-hue-amber-solid" />
                    <span>Target date {formatReleaseDate(readiness.past_target_date)} has passed.</span>
                </div>
            )}
            {error && (
                <div role="alert" className="flex items-center gap-2 text-error text-meta">
                    <CircleAlert aria-hidden className="size-3.5 shrink-0" />
                    <span>{error}</span>
                </div>
            )}
        </DialogShell>
    )
}

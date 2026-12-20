import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { DatePicker } from "@denrei/kit/components/app/pickers"
import { Chip } from "@denrei/kit/components/app/pills"
import { CalendarDays, CircleAlert, TriangleAlert } from "lucide-react"
import { useState } from "react"
import { formatDay, localToday } from "@/lib/dates"
import { formatReleaseLabel, ReadinessReasonList, type ReleaseReadinessData } from "./releases-data"

const DIALOG_WIDTH_PX = 480

export type ReleaseDialogProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    version: string
    name: string | null
    readiness: ReleaseReadinessData
    isSubmitting?: boolean
    error?: string
    onConfirm: (date: string) => void
}

export function ReleaseDialog({ open, ...props }: ReleaseDialogProps) {
    return open ? <ReleaseDialogForm {...props} /> : null
}

function ReleaseDialogForm({
    onOpenChange,
    version,
    name,
    readiness,
    isSubmitting,
    error,
    onConfirm,
}: Omit<ReleaseDialogProps, "open">) {
    const [date, setDate] = useState(localToday)
    const isNotReady = readiness.reasons.length > 0
    const formattedDate = formatDay(date)

    return (
        <DialogShell
            open
            onOpenChange={onOpenChange}
            title={`Release ${formatReleaseLabel({ version, name })}`}
            width={DIALOG_WIDTH_PX}
            onSubmit={() => {
                if (!isSubmitting) onConfirm(date)
            }}
            primary={{
                label: isSubmitting ? "Releasing…" : "Release",
                disabled: isSubmitting,
            }}
        >
            <div className="flex flex-col gap-1.5">
                <span className="font-medium text-fg-secondary text-meta">Release date</span>
                <DatePicker value={date} onChange={(next) => setDate(next ?? localToday())} clearLabel="Reset to today">
                    <Chip aria-label={`Release date: ${formattedDate}`} icon={<CalendarDays />} label={formattedDate} />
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
            {error && (
                <div role="alert" className="flex items-center gap-2 text-error text-meta">
                    <CircleAlert aria-hidden className="size-3.5 shrink-0" />
                    <span>{error}</span>
                </div>
            )}
        </DialogShell>
    )
}

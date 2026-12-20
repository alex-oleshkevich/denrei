import { CalendarDays } from "lucide-react"
import { useId } from "react"
import { formatDay } from "../../lib/dates"
import { cn } from "../../lib/utils"
import { FieldNote } from "./auth-fields"
import { DatePicker } from "./pickers"
import { Chip } from "./pills"

export type DateFieldProps = {
    label: string
    hint?: string
    /** A calendar day, "2026-12-20". */
    value: string
    onChange: (day: string | undefined) => void
    clearLabel: string
    error?: string
}

/** A labelled calendar day: a chip that opens the date picker, with its error or hint below. */
export function DateField({ label, hint, value, onChange, clearLabel, error }: DateFieldProps) {
    const noteId = useId()
    const note = error ?? hint
    const day = formatDay(value)
    return (
        <div className="flex flex-col gap-1.5">
            <span className="font-medium text-fg-secondary text-meta">{label}</span>
            <DatePicker value={value} onChange={onChange} clearLabel={clearLabel}>
                <Chip
                    aria-label={`${label}: ${day}`}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={note ? noteId : undefined}
                    icon={<CalendarDays />}
                    label={day}
                    className={cn("self-start", error && "border-error")}
                />
            </DatePicker>
            <FieldNote id={noteId} hint={hint} error={error} />
        </div>
    )
}

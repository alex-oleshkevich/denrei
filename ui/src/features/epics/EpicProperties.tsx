import { HuePicker } from "@denrei/kit/components/app/hue-picker"
import { Person } from "@denrei/kit/components/app/people"
import {
    DatePicker,
    type PersonOption,
    PersonPicker,
    PickerPopover,
    usePickerOpen as useControllablePickerOpen,
} from "@denrei/kit/components/app/pickers"
import { HueDot } from "@denrei/kit/components/app/pills"
import { PropGroup, PropRow } from "@denrei/kit/components/app/properties"
import { localToday } from "@denrei/kit/lib/dates"
import { CalendarDays, CalendarRange, TriangleAlert } from "lucide-react"
import { memo } from "react"
import type { EpicPickerKind } from "@/commands"
import { EPIC_STATE_LABEL, type EpicChange, type EpicData, EpicStateIcon } from "@/features/issues"
import { formatDate } from "@/lib/dates"

const dayLabel = (name: string, iso: string | null, dateClassName?: string) =>
    iso ? (
        <>
            <span className="text-fg-tertiary">{name}</span>{" "}
            <span className={dateClassName}>{formatDate(`${iso}T00:00:00`)}</span>
        </>
    ) : (
        <span className="text-fg-tertiary">{name} date</span>
    )

export type EpicPropertiesProps = {
    epic: EpicData
    assignable: readonly PersonOption[]
    people: readonly PersonOption[]
    onChange: (change: EpicChange) => void
    open?: EpicPickerKind | null
    onOpenChange?: (picker: EpicPickerKind) => (next: boolean) => void
}

export const EpicProperties = memo(function EpicProperties({
    epic,
    assignable,
    people,
    onChange,
    open,
    onOpenChange,
}: EpicPropertiesProps) {
    const lead = people.find((person) => person.id === epic.lead_id)
    const pickerProps = (picker: EpicPickerKind) => ({
        open: onOpenChange ? open === picker : undefined,
        onOpenChange: onOpenChange?.(picker),
    })
    const huePicker = pickerProps("hue")
    const [isHueOpen, setHueOpen] = useControllablePickerOpen(huePicker.open, huePicker.onOpenChange)
    const isOverdue = epic.state !== "done" && epic.target_date !== null && epic.target_date < localToday()
    const targetClassName = isOverdue ? "text-error" : undefined

    return (
        <PropGroup title={<span className="@max-5xl/panel:sr-only">Properties</span>}>
            <PropRow
                render={<div />}
                icon={<EpicStateIcon state={epic.state} />}
                className="hover:bg-transparent hover:text-fg-secondary"
            >
                {EPIC_STATE_LABEL[epic.state]}
            </PropRow>
            <PersonPicker
                value={lead?.id}
                people={assignable}
                noneLabel="No lead"
                placeholder="Set lead…"
                title="Lead"
                {...pickerProps("lead")}
                onChange={(lead_id) => onChange({ lead_id: lead_id ?? null })}
            >
                <PropRow label="Lead" emptyText="Lead" icon={<Person person={lead} size={16} />}>
                    {lead?.name}
                </PropRow>
            </PersonPicker>
            <DatePicker
                value={epic.start_date ?? undefined}
                clearLabel="Remove start date"
                title="Start date"
                {...pickerProps("start_date")}
                onChange={(date) => onChange({ start_date: date ?? null })}
            >
                <PropRow icon={<CalendarRange />}>{dayLabel("Start", epic.start_date)}</PropRow>
            </DatePicker>
            <DatePicker
                value={epic.target_date ?? undefined}
                clearLabel="Remove target date"
                title="Target date"
                {...pickerProps("target_date")}
                onChange={(date) => onChange({ target_date: date ?? null })}
            >
                <PropRow icon={<CalendarDays className={targetClassName} />}>
                    {dayLabel("Target", epic.target_date, targetClassName)}
                    {isOverdue && (
                        <TriangleAlert
                            role="img"
                            aria-label="Target date passed"
                            className="ml-1.5 inline size-3.5 align-text-bottom text-error"
                        />
                    )}
                </PropRow>
            </DatePicker>
            <PickerPopover
                trigger={
                    <PropRow label="Color" icon={<HueDot hue={epic.hue} />}>
                        <span className="capitalize">{epic.hue}</span>
                    </PropRow>
                }
                open={isHueOpen}
                onOpenChange={setHueOpen}
                title="Color"
                className="w-auto max-md:px-3 max-md:pb-3"
            >
                <HuePicker value={epic.hue} onChange={(hue) => onChange({ hue })} />
            </PickerPopover>
        </PropGroup>
    )
})

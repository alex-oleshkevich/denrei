import { HuePicker } from "@denrei/kit/components/app/hue-picker"
import { Person } from "@denrei/kit/components/app/people"
import { DatePicker, type PersonOption, PersonPicker } from "@denrei/kit/components/app/pickers"
import { HueDot } from "@denrei/kit/components/app/pills"
import { PropGroup, PropRow } from "@denrei/kit/components/app/properties"
import { Popover, PopoverContent, PopoverTrigger } from "@denrei/kit/components/ui/popover"
import { CalendarDays, CalendarRange } from "lucide-react"
import { memo } from "react"
import { EPIC_STATE_LABEL, type EpicChange, type EpicData, EpicStateIcon } from "@/features/issues"
import { formatDate } from "@/lib/dates"

const dayLabel = (name: string, iso: string | null) =>
    iso ? (
        <>
            <span className="text-fg-tertiary">{name}</span> {formatDate(`${iso}T00:00:00`)}
        </>
    ) : (
        <span className="text-fg-tertiary">{name} date</span>
    )

export type EpicPropertiesProps = {
    epic: EpicData
    assignable: readonly PersonOption[]
    people: readonly PersonOption[]
    onChange: (change: EpicChange) => void
}

export const EpicProperties = memo(function EpicProperties({
    epic,
    assignable,
    people,
    onChange,
}: EpicPropertiesProps) {
    const lead = people.find((person) => person.id === epic.lead_id)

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
                onChange={(lead_id) => onChange({ lead_id: lead_id ?? null })}
            >
                <PropRow icon={<Person person={lead} size={16} />}>
                    {lead?.name ?? <span className="text-fg-tertiary">Lead</span>}
                </PropRow>
            </PersonPicker>
            <DatePicker
                value={epic.start_date ?? undefined}
                clearLabel="Remove start date"
                onChange={(date) => onChange({ start_date: date ?? null })}
            >
                <PropRow icon={<CalendarRange />}>{dayLabel("Start", epic.start_date)}</PropRow>
            </DatePicker>
            <DatePicker
                value={epic.target_date ?? undefined}
                clearLabel="Remove target date"
                onChange={(date) => onChange({ target_date: date ?? null })}
            >
                <PropRow icon={<CalendarDays />}>{dayLabel("Target", epic.target_date)}</PropRow>
            </DatePicker>
            <Popover>
                <PopoverTrigger render={<PropRow icon={<HueDot hue={epic.hue} />} />}>
                    <span className="sr-only">Color: </span>
                    <span className="capitalize">{epic.hue}</span>
                </PopoverTrigger>
                <PopoverContent align="start" aria-label="Color" className="w-auto">
                    <HuePicker value={epic.hue} onChange={(hue) => onChange({ hue })} />
                </PopoverContent>
            </Popover>
        </PropGroup>
    )
})

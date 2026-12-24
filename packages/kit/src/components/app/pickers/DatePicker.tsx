import * as chrono from "chrono-node"
import { addDays, addWeeks, format, isSameDay, nextFriday, nextMonday, parseISO, startOfDay } from "date-fns"
import { memo, useState } from "react"
import { localDay } from "../../../lib/dates"
import { labelDayButton } from "../../../lib/day-label"
import { useAfterPaint } from "../../../lib/use-after-paint"
import { Calendar } from "../../ui/calendar"
import { Command, CommandItem, CommandList } from "../../ui/command"
import { type PickerBaseProps, PickerInput, PickerPopover, PickerTrail, pickerItem, usePickerOpen } from "./PickerList"

export type DatePickerProps = PickerBaseProps & {
    value: string | undefined
    onChange: (date: string | undefined) => void
    clearLabel: string
    /** The `yyyy-MM-dd` day that Today, Tomorrow and typed dates count from; the browser's day by default. */
    today?: string
}

const FRIDAY = 5
const MONDAY_START = 1

const QUICK_DATES = [
    { id: "today", label: "Today", date: (today: Date) => today },
    { id: "tomorrow", label: "Tomorrow", date: (today: Date) => addDays(today, 1) },
    {
        id: "end-of-week",
        label: "End of this week",
        date: (today: Date) => (today.getDay() === FRIDAY ? today : nextFriday(today)),
    },
    { id: "next-week", label: "Next week", date: (today: Date) => nextMonday(today) },
    { id: "two-weeks", label: "In two weeks", date: (today: Date) => addWeeks(today, 2) },
]

export const DatePicker = memo(function DatePicker({
    value,
    onChange,
    clearLabel,
    today,
    children,
    open,
    onOpenChange,
    hotkey,
    align,
    side,
    title,
}: DatePickerProps) {
    const [isOpen, setOpen] = usePickerOpen(open, onOpenChange)
    const pick = (date: string | undefined) => {
        setOpen(false)
        if (date !== value) onChange(date)
    }
    return (
        <PickerPopover
            trigger={children}
            open={isOpen}
            onOpenChange={setOpen}
            align={align}
            side={side}
            title={title}
            className="w-auto min-w-[260px] max-md:overflow-y-auto"
        >
            <DateOptions value={value} clearLabel={clearLabel} today={today} hotkey={hotkey} onPick={pick} />
        </PickerPopover>
    )
})

type DateOptionsProps = {
    value: string | undefined
    clearLabel: string
    today?: string
    hotkey?: string
    onPick: (date: string | undefined) => void
}

function DateOptions({ value, clearLabel, today: todayIso, hotkey, onPick }: DateOptionsProps) {
    const [text, setText] = useState("")
    const calendarReady = useAfterPaint()
    const today = todayIso ? parseISO(todayIso) : startOfDay(new Date())
    const selected = value ? parseISO(value) : undefined
    const query = text.trim().toLowerCase()
    const parsed = query ? chrono.parseDate(text, today, { forwardDate: true }) : null
    const quick = query ? QUICK_DATES.filter((option) => option.label.toLowerCase().includes(query)) : QUICK_DATES
    const unreadable = query !== "" && !parsed && quick.length === 0 && !value
    const isSelected = (date: Date) => selected !== undefined && isSameDay(date, selected)
    return (
        <>
            <Command loop shouldFilter={false} className="rounded-none! bg-transparent p-0">
                <PickerInput
                    value={text}
                    onValueChange={setText}
                    placeholder="Try “next friday” or “in 3 days”…"
                    hotkey={hotkey}
                />
                {unreadable ? (
                    <>
                        {/* Stays mounted so the input's aria-controls points at a real element. */}
                        <CommandList hidden />
                        <div role="status" className="px-3 py-3 text-fg-tertiary text-ui max-md:px-4">
                            Can’t read “{text}” as a date
                        </div>
                    </>
                ) : (
                    <CommandList className="max-h-none p-1">
                        {parsed && (
                            <DateRow
                                id="parsed"
                                label={format(parsed, "EEEE, MMM d")}
                                meta={format(parsed, "yyyy")}
                                selected={isSelected(parsed)}
                                onSelect={() => onPick(localDay(parsed))}
                            />
                        )}
                        {quick.map((option) => {
                            const date = option.date(today)
                            return (
                                <DateRow
                                    key={option.id}
                                    id={option.id}
                                    label={option.label}
                                    meta={format(date, "EEE, MMM d")}
                                    selected={isSelected(date)}
                                    onSelect={() => onPick(localDay(date))}
                                />
                            )
                        })}
                        {value && <DateRow id="clear" label={clearLabel} onSelect={() => onPick(undefined)} />}
                    </CommandList>
                )}
            </Command>
            {/* Outside cmdk: its Enter and arrow handling would swallow the calendar's keyboard navigation. */}
            <div className="border-line-primary border-t">
                {calendarReady && (
                    <Calendar
                        mode="single"
                        selected={selected}
                        defaultMonth={selected ?? today}
                        today={today}
                        onSelect={(date) => date && onPick(localDay(date))}
                        labels={{ labelDayButton }}
                        weekStartsOn={MONDAY_START}
                        className="mx-auto bg-transparent"
                    />
                )}
            </div>
        </>
    )
}

type DateRowProps = { id: string; label: string; meta?: string; selected?: boolean; onSelect: () => void }

function DateRow({ id, label, meta, selected, onSelect }: DateRowProps) {
    return (
        <CommandItem value={id} onSelect={onSelect} data-checked={selected} className={pickerItem}>
            <span className="min-w-0 flex-1 truncate">{label}</span>
            <PickerTrail selected={selected} meta={meta} />
        </CommandItem>
    )
}

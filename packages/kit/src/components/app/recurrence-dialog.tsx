import { NumberField } from "@base-ui/react/number-field"
import { addMonths, parseISO } from "date-fns"
import { type ReactNode, useState } from "react"
import { formatDay, localDay } from "../../lib/dates"
import {
    describeRecurrence,
    formatRunTime,
    ordinalNames,
    type Recurrence,
    todayIn,
    type Weekday,
    weekdayNames,
    zoneName,
} from "../../lib/recurrence"
import { cn } from "../../lib/utils"
import { Button } from "../ui/button"
import { DialogShell } from "./dialog-shell"
import { DatePicker } from "./pickers/DatePicker"
import { inputClass } from "./settings/controls"
import { OptionSelect, selectTriggerClass } from "./settings/select"

export type RecurrenceDialogProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    value: Recurrence
    startsOn: string
    onSave: (value: Recurrence, startsOn: string) => void
    upcomingRuns?: Date[]
    isPreviewPending?: boolean
    previewError?: string
    onPreview: (value: Recurrence, startsOn: string) => void
    timeZone: string
}

const DIALOG_WIDTH_PX = 480
const MAX_INTERVAL = 99
const MAX_COUNT = 999
const DEFAULT_COUNT = 10
const DEFAULT_UNTIL_MONTHS = 1

const UNITS = ["hour", "day", "week", "month"] as const

export function RecurrenceDialog({
    open,
    onOpenChange,
    value,
    startsOn,
    onSave,
    upcomingRuns,
    isPreviewPending,
    previewError,
    onPreview,
    timeZone,
}: RecurrenceDialogProps) {
    const [draft, setDraft] = useState(value)
    const [start, setStart] = useState(startsOn)
    const [wasOpen, setWasOpen] = useState(open)
    if (open !== wasOpen) {
        setWasOpen(open)
        if (open) {
            setDraft(value)
            setStart(startsOn)
        }
    }

    const change = (next: Recurrence) => {
        setDraft(next)
        onPreview(next, start)
    }
    const changeStart = (next: string) => {
        setStart(next)
        onPreview(draft, next)
    }
    const toggleWeekday = (day: Weekday) => {
        const isPicked = (value: Weekday) => (value === day) !== draft.weekdays.includes(value)
        const weekdays = weekdayNames.map(({ value }) => value).filter(isPicked)
        if (weekdays.length) change({ ...draft, weekdays })
    }
    const { unit, interval, monthly, end } = draft
    const unitOptions = UNITS.map((option) => ({ value: option, label: interval === 1 ? option : `${option}s` }))

    return (
        <DialogShell
            open={open}
            onOpenChange={onOpenChange}
            title="Custom recurrence"
            width={DIALOG_WIDTH_PX}
            onSubmit={() => onSave(draft, start)}
            primary={{ label: "Done", disabled: isPreviewPending || Boolean(previewError) || !upcomingRuns?.length }}
        >
            <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-3">
                <Row label="Repeat every">
                    <NumberInput
                        label="Repeat every"
                        value={interval}
                        min={1}
                        max={MAX_INTERVAL}
                        onChange={(next) => change({ ...draft, interval: next })}
                    />
                    <OptionSelect
                        label="Repeat unit"
                        value={unit}
                        options={unitOptions}
                        onChange={(next) => change({ ...draft, unit: next })}
                    />
                </Row>

                {unit === "week" && (
                    <Row label="On">
                        <fieldset aria-label="Days of the week" className="flex min-w-0 flex-wrap gap-controls-1">
                            {weekdayNames.map((day) => (
                                <Button
                                    key={day.value}
                                    type="button"
                                    variant="toggle"
                                    size="sm"
                                    className="max-md:min-w-control"
                                    aria-label={day.name}
                                    aria-pressed={draft.weekdays.includes(day.value)}
                                    onClick={() => toggleWeekday(day.value)}
                                >
                                    {day.short.slice(0, 2)}
                                </Button>
                            ))}
                        </fieldset>
                    </Row>
                )}

                {unit === "month" && (
                    <Row label="On">
                        <OptionSelect
                            label="Day of the month"
                            value={monthly.kind}
                            options={[
                                { value: "day", label: "day" },
                                { value: "nth", label: "the" },
                            ]}
                            onChange={(kind) =>
                                change({
                                    ...draft,
                                    monthly: kind === "day" ? { kind, day: 1 } : { kind, nth: 1, weekday: "MO" },
                                })
                            }
                        />
                        {monthly.kind === "day" ? (
                            <NumberInput
                                label="Day"
                                value={monthly.day}
                                min={1}
                                max={31}
                                onChange={(day) => change({ ...draft, monthly: { kind: "day", day } })}
                            />
                        ) : (
                            <>
                                <OptionSelect
                                    label="Week of the month"
                                    value={String(monthly.nth)}
                                    options={ordinalNames.map((option) => ({ ...option, value: String(option.value) }))}
                                    onChange={(nth) =>
                                        change({
                                            ...draft,
                                            monthly: { ...monthly, nth: Number(nth) as 1 | 2 | 3 | 4 | -1 },
                                        })
                                    }
                                />
                                <OptionSelect
                                    label="Weekday"
                                    value={monthly.weekday}
                                    options={weekdayNames.map((day) => ({ value: day.value, label: day.name }))}
                                    onChange={(weekday) => change({ ...draft, monthly: { ...monthly, weekday } })}
                                />
                            </>
                        )}
                    </Row>
                )}

                <Row label="At">
                    {unit === "hour" ? (
                        <span>minute</span>
                    ) : (
                        <>
                            <NumberInput
                                label="Hour"
                                value={draft.hour}
                                min={0}
                                max={23}
                                padded
                                onChange={(hour) => change({ ...draft, hour })}
                            />
                            <span aria-hidden>:</span>
                        </>
                    )}
                    <NumberInput
                        label="Minute"
                        value={draft.minute}
                        min={0}
                        max={59}
                        padded
                        onChange={(minute) => change({ ...draft, minute })}
                    />
                </Row>

                <Row label="Starts">
                    <DatePicker
                        value={start}
                        onChange={(date) => changeStart(date ?? todayIn(timeZone))}
                        clearLabel="Start today"
                        today={todayIn(timeZone)}
                    >
                        <button type="button" className={selectTriggerClass}>
                            <span className="sr-only">Starts: </span>
                            {formatDay(start)}
                        </button>
                    </DatePicker>
                </Row>

                <Row label="Ends">
                    <OptionSelect
                        label="Ends"
                        value={end.kind}
                        options={[
                            { value: "never", label: "Never" },
                            { value: "count", label: "After" },
                            { value: "until", label: "On" },
                        ]}
                        onChange={(kind) =>
                            change({
                                ...draft,
                                end:
                                    kind === "count"
                                        ? { kind, count: DEFAULT_COUNT }
                                        : kind === "until"
                                          ? { kind, date: defaultUntil(start, todayIn(timeZone)) }
                                          : { kind },
                            })
                        }
                    />
                    {end.kind === "count" && (
                        <>
                            <NumberInput
                                label="Times"
                                value={end.count}
                                min={1}
                                max={MAX_COUNT}
                                onChange={(count) => change({ ...draft, end: { kind: "count", count } })}
                            />
                            <span>times</span>
                        </>
                    )}
                    {end.kind === "until" && (
                        <DatePicker
                            value={end.date}
                            onChange={(date) =>
                                change({ ...draft, end: date ? { kind: "until", date } : { kind: "never" } })
                            }
                            clearLabel="Never end"
                            today={todayIn(timeZone)}
                        >
                            <button type="button" className={selectTriggerClass}>
                                <span className="sr-only">Ends on: </span>
                                {formatDay(end.date)}
                            </button>
                        </DatePicker>
                    )}
                </Row>
            </div>

            <section aria-label="Next runs" className="flex flex-col gap-2 border-line-secondary border-t pt-4">
                <p aria-live="polite" className="text-fg-primary">
                    {describeRecurrence(draft)}
                </p>
                {previewError ? (
                    <p role="alert" className="text-error">
                        {previewError}
                    </p>
                ) : (
                    upcomingRuns &&
                    (upcomingRuns.length ? (
                        <ul className="flex flex-col gap-0.5 tabular-nums">
                            {upcomingRuns.map((run) => (
                                <li key={run.getTime()}>{formatRunTime(run, timeZone, true)}</li>
                            ))}
                        </ul>
                    ) : (
                        <p className="text-fg-tertiary">No upcoming runs</p>
                    ))
                )}
                <p className="text-fg-tertiary text-meta">Times in {zoneName(timeZone)}</p>
            </section>
        </DialogShell>
    )
}

function defaultUntil(start: string, today: string) {
    return localDay(addMonths(parseISO(start > today ? start : today), DEFAULT_UNTIL_MONTHS))
}

type RowProps = { label: string; children: ReactNode }

function Row({ label, children }: RowProps) {
    return (
        <>
            <span className="text-fg-tertiary">{label}</span>
            <div className="flex min-w-0 flex-wrap items-center gap-2">{children}</div>
        </>
    )
}

type NumberInputProps = {
    label: string
    value: number
    min: number
    max: number
    padded?: boolean
    onChange: (value: number) => void
}

function NumberInput({ label, value, min, max, padded, onChange }: NumberInputProps) {
    return (
        <NumberField.Root
            value={value}
            min={min}
            max={max}
            format={{ maximumFractionDigits: 0, minimumIntegerDigits: padded ? 2 : 1 }}
            onValueChange={(next) => {
                if (next !== null && Number.isInteger(next) && next >= min && next <= max) onChange(next)
            }}
        >
            <NumberField.Input aria-label={label} className={cn(inputClass, "w-16 text-center tabular-nums")} />
        </NumberField.Root>
    )
}

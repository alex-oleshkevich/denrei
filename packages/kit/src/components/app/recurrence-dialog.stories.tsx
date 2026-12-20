import { useState } from "react"
import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import {
    defaultRecurrence,
    describeRecurrence,
    fromRRule,
    type Recurrence,
    recurrencePresets,
    toRRule,
} from "../../lib/recurrence"
import { Button } from "../ui/button"
import { RecurrenceDialog, type RecurrenceDialogProps } from "./recurrence-dialog"

// Sample runs in Europe/Warsaw winter time (UTC+1), so they read as each rule says.
const warsaw = (month: number, day: number, hour: number, minute = 0) =>
    new Date(Date.UTC(2027, month - 1, day, hour - 1, minute))
const upcomingRuns = [warsaw(1, 4, 9, 30), warsaw(1, 6, 9, 30), warsaw(1, 11, 9, 30)]
const lastFridays = [warsaw(1, 29, 17), warsaw(2, 26, 17), warsaw(3, 26, 17)]
const dailyRuns = [warsaw(1, 4, 9), warsaw(1, 5, 9), warsaw(1, 6, 9)]

function Stateful(args: RecurrenceDialogProps) {
    const [open, setOpen] = useState(args.open)
    return (
        <>
            <Button variant="outline" onClick={() => setOpen(true)}>
                Custom recurrence
            </Button>
            <RecurrenceDialog
                {...args}
                open={open}
                onOpenChange={setOpen}
                onSave={(value, startsOn) => {
                    args.onSave(value, startsOn)
                    setOpen(false)
                }}
            />
        </>
    )
}

const meta = preview.meta({
    title: "Components/Recurrence dialog",
    tags: ["autodocs"],
    component: RecurrenceDialog,
    args: {
        open: true,
        onOpenChange: fn(),
        value: fromRRule("FREQ=WEEKLY;BYDAY=MO,WE;BYHOUR=9;BYMINUTE=30"),
        startsOn: "2027-01-04",
        onSave: fn(),
        upcomingRuns,
        onPreview: fn(),
        timeZone: "Europe/Warsaw",
    },
    parameters: { docs: { story: { inline: false, iframeHeight: "560px" } } },
    render: (args) => <Stateful {...args} />,
})

export const Hourly = meta.story({
    args: {
        value: fromRRule("FREQ=HOURLY;BYMINUTE=15"),
        upcomingRuns: [warsaw(1, 4, 9, 15), warsaw(1, 4, 10, 15), warsaw(1, 4, 11, 15)],
    },
})

export const Daily = meta.story({ args: { value: defaultRecurrence, upcomingRuns: dailyRuns } })

export const Weekly = meta.story({})

export const Monthly = meta.story({
    args: {
        value: fromRRule("FREQ=MONTHLY;BYMONTHDAY=15;BYHOUR=9;BYMINUTE=0"),
        upcomingRuns: [warsaw(1, 15, 9), warsaw(2, 15, 9), warsaw(3, 15, 9)],
    },
})

export const MonthlyLastFriday = meta.story({
    args: { value: fromRRule("FREQ=MONTHLY;BYDAY=FR;BYSETPOS=-1;BYHOUR=17;BYMINUTE=0"), upcomingRuns: lastFridays },
})

export const EndsAfterCount = meta.story({
    args: { value: fromRRule("FREQ=DAILY;BYHOUR=9;BYMINUTE=0;COUNT=5"), upcomingRuns: dailyRuns },
})

export const EndsOnDate = meta.story({
    args: {
        value: fromRRule("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;BYHOUR=9;BYMINUTE=30;UNTIL=20270331"),
        upcomingRuns: [warsaw(1, 4, 9, 30), warsaw(1, 6, 9, 30), warsaw(1, 18, 9, 30)],
    },
})

export const NoUpcomingRuns = meta.story({
    args: { value: fromRRule("FREQ=DAILY;BYHOUR=9;BYMINUTE=0;UNTIL=20261231"), upcomingRuns: [] },
})

export const RunsNotLoaded = meta.story({ args: { upcomingRuns: undefined } })

export const PreviewFailed = meta.story({
    args: { upcomingRuns: undefined, previewError: "Choose a start date within the last year or the next two years." },
})

export const Dark = meta.story({
    args: { value: fromRRule("FREQ=MONTHLY;BYDAY=FR;BYSETPOS=-1;BYHOUR=17;BYMINUTE=0"), upcomingRuns: lastFridays },
    globals: { theme: "dark" },
})

const samples: { label: string; recurrence: Recurrence }[] = [
    ...recurrencePresets,
    { label: "AC 11", recurrence: fromRRule("FREQ=WEEKLY;BYDAY=MO,WE;BYHOUR=9;BYMINUTE=30") },
    ...[
        "FREQ=HOURLY;BYMINUTE=15",
        "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;BYHOUR=9;BYMINUTE=30",
        "FREQ=MONTHLY;BYMONTHDAY=15;BYHOUR=9;BYMINUTE=0",
        "FREQ=MONTHLY;BYDAY=FR;BYSETPOS=-1;BYHOUR=17;BYMINUTE=0",
        "FREQ=DAILY;BYHOUR=9;BYMINUTE=0;COUNT=5",
        "FREQ=DAILY;BYHOUR=9;BYMINUTE=0;UNTIL=20270331",
    ].map((rule) => ({ label: "AC 24", recurrence: fromRRule(rule) })),
]

/** Each rule, its parse back and its text: `fromRRule(toRRule(r))` must equal `r` (AC 23). */
export const RoundTrip = meta.story({
    parameters: { layout: "padded", docs: { story: { inline: true } } },
    render: () => (
        <table className="text-left text-ui">
            <thead className="text-fg-tertiary">
                <tr>
                    <th className="py-1 pr-4 font-normal">Sample</th>
                    <th className="py-1 pr-4 font-normal">RRULE</th>
                    <th className="py-1 pr-4 font-normal">Parse back</th>
                    <th className="py-1 font-normal">Description</th>
                </tr>
            </thead>
            <tbody className="text-fg-primary">
                {samples.map(({ label, recurrence }) => {
                    const rule = toRRule(recurrence)
                    const equal = JSON.stringify(fromRRule(rule)) === JSON.stringify(recurrence)
                    return (
                        <tr key={`${label} ${rule}`} className="border-line-secondary border-t">
                            <td className="py-1 pr-4 text-fg-secondary">{label}</td>
                            <td className="py-1 pr-4 font-mono text-meta">{rule}</td>
                            <td className={equal ? "py-1 pr-4 text-hue-green-solid" : "py-1 pr-4 text-error"}>
                                {equal ? "Equal" : "Differs"}
                            </td>
                            <td className="py-1">{describeRecurrence(recurrence)}</td>
                        </tr>
                    )
                })}
            </tbody>
        </table>
    ),
})

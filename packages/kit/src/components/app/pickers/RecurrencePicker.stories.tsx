import { useState } from "react"
import { fn } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { defaultRecurrence, fromRRule } from "../../../lib/recurrence"
import { RecurrencePicker, type RecurrencePickerProps } from "./RecurrencePicker"

// 9:00 in Europe/Warsaw winter time (UTC+1).
const upcomingRuns = ["2027-01-04T08:00:00Z", "2027-01-05T08:00:00Z", "2027-01-06T08:00:00Z"].map(
    (run) => new Date(run),
)

function Stateful(args: RecurrencePickerProps) {
    const [value, setValue] = useState(args.value)
    const [startsOn, setStartsOn] = useState(args.startsOn)
    return (
        <RecurrencePicker
            {...args}
            value={value}
            startsOn={startsOn}
            onChange={(next, nextStartsOn) => {
                args.onChange(next, nextStartsOn)
                setValue(next)
                setStartsOn(nextStartsOn)
            }}
        />
    )
}

const meta = preview.meta({
    title: "Components/Recurrence picker",
    tags: ["autodocs"],
    component: RecurrencePicker,
    args: {
        value: defaultRecurrence,
        startsOn: "2027-01-04",
        onChange: fn(),
        upcomingRuns,
        onPreview: fn(),
        timeZone: "Europe/Warsaw",
    },
    parameters: { layout: "padded" },
    render: (args) => <Stateful {...args} />,
})

export const Closed = meta.story({})

export const OpenWithPresets = meta.story({
    args: { open: true },
    parameters: { docs: { story: { inline: false, iframeHeight: "320px" } } },
})

export const CustomSelected = meta.story({
    args: { open: true, value: fromRRule("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;BYHOUR=9;BYMINUTE=30") },
    parameters: { docs: { story: { inline: false, iframeHeight: "320px" } } },
})

export const Disabled = meta.story({ args: { disabled: true } })

export const NoUpcomingRuns = meta.story({ args: { upcomingRuns: [] } })

export const NextRunHidden = meta.story({ args: { showsNextRun: false } })

export const LongSummary = meta.story({
    args: { value: fromRRule("FREQ=WEEKLY;INTERVAL=3;BYDAY=MO,TU,WE,TH,SA,SU;BYHOUR=17;BYMINUTE=45;UNTIL=20271231") },
    decorators: [
        (Story) => (
            <div className="w-72">
                <Story />
            </div>
        ),
    ],
})

export const Dark = meta.story({ ...OpenWithPresets.input, globals: { theme: "dark" } })

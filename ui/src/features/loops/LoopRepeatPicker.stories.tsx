import { Chip } from "@denrei/kit/components/app/pills"
import { describeRecurrence, fromRRule } from "@denrei/kit/lib/recurrence"
import { Repeat2 } from "lucide-react"
import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { LoopRepeatPicker } from "./LoopRepeatPicker"
import { mockLoopPreview, sampleLoop, withLoopQueries } from "./loops-sample"

const triage = sampleLoop()
const custom = "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;BYHOUR=9;BYMINUTE=30"

const meta = preview.meta({
    title: "Blocks/Loops/Loop repeat picker",
    component: LoopRepeatPicker,
    args: {
        workspace: "acme",
        timeZone: "Europe/Warsaw",
        recurrence: triage.recurrence,
        startsOn: triage.starts_on,
        savedRuns: triage.upcoming_runs,
        onChange: fn(),
        children: <Chip icon={<Repeat2 />} label={describeRecurrence(fromRRule(triage.recurrence))} />,
    },
    decorators: [withLoopQueries("p-4")],
    beforeEach({ msw }) {
        msw.use(mockLoopPreview())
    },
})

export const Closed = meta.story({})

export const Open = meta.story({ args: { open: true } })

export const CustomSelected = meta.story({
    args: {
        open: true,
        recurrence: custom,
        children: <Chip icon={<Repeat2 />} label={describeRecurrence(fromRRule(custom))} />,
    },
})

export const NewLoop = meta.story({ args: { open: true, savedRuns: undefined } })

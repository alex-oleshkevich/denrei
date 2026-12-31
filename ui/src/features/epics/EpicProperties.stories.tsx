import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { EpicProperties } from "./EpicProperties"
import { sampleEpic, samplePeople } from "./epics-sample"

const epic = sampleEpic({
    epic_id: "e1",
    title: "Offline sync",
    hue: "indigo",
    start_date: "2026-11-03",
    target_date: "2030-12-05",
})

const meta = preview.meta({
    title: "Blocks/Epics/Epic properties",
    component: EpicProperties,
    args: { epic, assignable: samplePeople, people: samplePeople, onChange: fn() },
    decorators: [
        (Story) => (
            <div className="w-72 p-4">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})

export const NoLeadNoDates = meta.story({
    args: { epic: { ...epic, lead_id: null, start_date: null, target_date: null, state: "planned" } },
})

export const LeadLeftTheWorkspace = meta.story({
    args: { epic: { ...epic, lead_id: "gone" } },
})

export const Done = meta.story({ args: { epic: { ...epic, state: "done" } } })

export const Overdue = meta.story({ args: { epic: { ...epic, target_date: "2026-12-05" } } })

export const OverdueDone = meta.story({ args: { epic: { ...epic, target_date: "2026-12-05", state: "done" } } })

export const ChangesLead = meta.story({})

export const ClearsLead = meta.story({})

export const TargetBeforeStartKeepsSaved = meta.story({})

export const DateInWords = meta.story({
    args: { epic: { ...epic, start_date: null } },
})

export const UnreadableDate = meta.story({
    args: { epic: { ...epic, start_date: null } },
})

export const ClearsStartDate = meta.story({})

export const ColorOpen = meta.story({})

export const Dark = meta.story({ ...Default.input, globals: { theme: "dark" } })

export const PerfOpenLeadPicker = meta.story({
    tags: ["perf", "!dev"],
})

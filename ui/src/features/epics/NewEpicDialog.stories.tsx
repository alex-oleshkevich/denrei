import { Button } from "@denrei/kit/components/ui/button"
import { useState } from "react"
import { fn } from "storybook/test"
import { ApiError } from "@/lib/api"
import { sampleProjects } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { sampleEpic, samplePeople } from "./epics-sample"
import { NewEpicDialog, type NewEpicDialogProps } from "./NewEpicDialog"

const created = sampleEpic({ epic_id: "e1", title: "Offline sync", lead_id: null, target_date: null })

const meta = preview.meta({
    title: "Blocks/Epics/New epic dialog",
    component: NewEpicDialog,
    args: {
        open: true,
        onOpenChange: fn(),
        projects: sampleProjects,
        projectId: sampleProjects[1]?.project_id ?? "",
        onProjectChange: fn(),
        assignable: samplePeople,
        onCreate: fn(async () => created),
        onOpenEpic: fn(),
    },
    parameters: { layout: "fullscreen" },
})

export const Open = meta.story({})

export const Filled = meta.story({})

export const Creates = meta.story({})

export const ServerErrorOnField = meta.story({
    args: {
        onCreate: async () => {
            throw new ApiError(422, "The target date is invalid.", {
                target_date: "The target date cannot be before the start date.",
            })
        },
    },
})

export const TitleError = meta.story({
    args: {
        onCreate: async () => {
            throw new ApiError(422, "The title is invalid.", {
                title: "The title may not be greater than 255 characters.",
            })
        },
    },
})

export const NetworkError = meta.story({
    args: {
        onCreate: async () => {
            throw new TypeError("Failed to fetch")
        },
    },
})

export const Creating = meta.story({
    args: { onCreate: () => new Promise(() => undefined) },
})

export const LongTitle = meta.story({})

export const PickLead = meta.story({})

export const DatesInWords = meta.story({})

export const DatesOpen = meta.story({})

export const Dark = meta.story({ ...Filled.input, globals: { theme: "dark" } })

export const DatesOpenDark = meta.story({ ...DatesOpen.input, globals: { theme: "dark" } })

export const ServerErrorOnFieldDark = meta.story({ ...ServerErrorOnField.input, globals: { theme: "dark" } })

function OpenFromButton(args: NewEpicDialogProps) {
    const [isOpen, setIsOpen] = useState(false)
    return (
        <>
            <Button onClick={() => setIsOpen(true)}>New epic</Button>
            <NewEpicDialog {...args} open={isOpen} onOpenChange={setIsOpen} />
        </>
    )
}

export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
    render: (args) => <OpenFromButton {...args} />,
})

export const PerfTitleKeystroke = meta.story({
    tags: ["perf", "!dev"],
})

export const PerfOpenLeadPicker = meta.story({
    tags: ["perf", "!dev"],
})

export const PerfOpenDatePicker = meta.story({
    tags: ["perf", "!dev"],
})

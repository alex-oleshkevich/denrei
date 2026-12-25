import { Chip } from "@denrei/kit/components/app/pills"
import { useState } from "react"
import { fn } from "storybook/test"
import { StatusIcon } from "@/features/issues"
import { sampleReleaseStatuses } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { ReleaseStatusPicker, type ReleaseStatusPickerProps } from "./ReleaseStatusPicker"
import { releaseStatusData } from "./release-statuses-data"

const statuses = releaseStatusData(sampleReleaseStatuses)
const statusId = (stage: string) => statuses.find((status) => status.stage === stage)?.id ?? ""

function Stateful(args: ReleaseStatusPickerProps) {
    const [value, setValue] = useState(args.value)
    const current = statuses.find((status) => status.id === value)
    return (
        <ReleaseStatusPicker
            {...args}
            value={value}
            stage={current?.stage ?? args.stage}
            onChange={(next) => {
                args.onChange(next)
                setValue(next)
            }}
        >
            <Chip icon={<StatusIcon status={current} />} label={current?.name ?? ""} />
        </ReleaseStatusPicker>
    )
}

const meta = preview.meta({
    title: "Blocks/Releases/Release status picker",
    component: ReleaseStatusPicker,
    args: {
        value: statusId("planning"),
        statuses,
        stage: "planning",
        wasReleased: false,
        onChange: fn(),
        onRelease: fn(),
        children: <button type="button">Status</button>,
    },
    parameters: { layout: "padded" },
    render: (args) => <Stateful {...args} />,
})

const open = { docs: { story: { inline: false, iframeHeight: "360px" } } }

export const Planned = meta.story({ args: { open: true }, parameters: open })
export const ShippedBefore = meta.story({ args: { open: true, wasReleased: true }, parameters: open })
export const Released = meta.story({
    args: { open: true, value: statusId("released"), stage: "released", wasReleased: true },
    parameters: open,
})
export const Canceled = meta.story({
    args: { open: true, value: statusId("canceled"), stage: "canceled" },
    parameters: open,
})
export const Closed = meta.story({})
export const Dark = meta.story({ ...Planned.input, globals: { theme: "dark" } })

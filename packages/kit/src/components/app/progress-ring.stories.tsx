import preview from "../../../.storybook/preview"
import { ProgressPercent, ProgressRing } from "./progress-ring"

const meta = preview.meta({
    title: "Components/Progress ring",
    tags: ["autodocs"],
    component: ProgressRing,
    args: { value: 3, max: 8, label: "3 of 8" },
    render: (args) => <ProgressRing {...args} className="size-6" />,
})

export const Empty = meta.story({
    args: { value: 0, max: 8, label: "0 of 8" },
})

export const Partial = meta.story({})

export const Full = meta.story({ args: { value: 8, max: 8, label: "8 of 8" } })

export const NoItems = meta.story({
    args: { value: 0, max: 0, label: "0 of 0" },
})

export const Warning = meta.story({
    args: { value: 86, max: 100, label: "Context 86%", tone: "warning" },
})

export const Danger = meta.story({
    args: { value: 100, max: 100, label: "Context full", tone: "danger" },
})

export const Dark = meta.story({ ...Partial.input, globals: { theme: "dark" } })

/** The ring beside its percent, as list rows show progress. */
export const WithPercent = meta.story({
    args: { value: 5, max: 8, label: "5 of 8 items completed" },
    render: (args) => <ProgressPercent {...args} />,
})

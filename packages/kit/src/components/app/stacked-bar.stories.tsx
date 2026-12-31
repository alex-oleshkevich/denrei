import preview from "../../../.storybook/preview"
import { StackedBar } from "./stacked-bar"

const meta = preview.meta({
    title: "Components/Stacked bar",
    component: StackedBar,
    tags: ["autodocs"],
    args: { emptyLabel: "No checks" },
    decorators: [
        (Story) => (
            <div className="w-full max-w-xl">
                <Story />
            </div>
        ),
    ],
})

export const Empty = meta.story({
    args: {
        segments: [
            { label: "Passed", value: 0, className: "bg-status-completed" },
            { label: "Running", value: 0, className: "bg-status-started" },
        ],
    },
})

export const OneSegment = meta.story({
    args: { segments: [{ label: "Passed", value: 6, className: "bg-status-completed" }] },
})

export const ManySegments = meta.story({
    args: {
        segments: [
            { label: "Passed", value: 4, className: "bg-status-completed" },
            { label: "Running", value: 2, className: "bg-status-started" },
            { label: "Queued", value: 1, className: "bg-status-unstarted" },
            { label: "Skipped", value: 1, className: "bg-status-canceled" },
        ],
    },
})

export const ZeroSegmentSkipped = meta.story({
    args: {
        segments: [
            { label: "Passed", value: 3, className: "bg-status-completed" },
            { label: "Running", value: 0, className: "bg-status-started" },
            { label: "Queued", value: 5, className: "bg-status-unstarted" },
        ],
    },
})

export const Dark = meta.story({ ...ManySegments.input, globals: { theme: "dark" } })

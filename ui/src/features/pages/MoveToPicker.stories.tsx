import { Button } from "@denrei/kit/components/ui/button"
import { useState } from "react"
import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { MoveToPicker, type MoveToPickerProps } from "./MoveToPicker"
import { sampleHomes } from "./pages-sample"

const sampleMoveTargets = [
    { page_id: "01900000-0000-7000-8000-000000000021", title: "Mobile handbook" },
    { page_id: "01900000-0000-7000-8000-000000000025", title: "SSO runbook", path: "Mobile handbook › SSO rollout" },
]

function Stateful(args: MoveToPickerProps) {
    const [value, setValue] = useState(args.value)
    return (
        <MoveToPicker
            {...args}
            value={value}
            onChange={(next) => {
                args.onChange(next)
                setValue(next)
            }}
        >
            <Button variant="outline">Move to…</Button>
        </MoveToPicker>
    )
}

const meta = preview.meta({
    title: "Blocks/Pages/MoveToPicker",
    component: MoveToPicker,
    args: { homes: sampleHomes, value: "p1", onChange: fn(), children: <button type="button">Move to…</button> },
    parameters: { layout: "padded" },
    render: (args) => <Stateful {...args} />,
})

export const Default = meta.story({})

export const MoveToWiki = meta.story({})

export const MoveToProject = meta.story({
    args: { value: null },
})

export const CurrentHomeSendsNothing = meta.story({})

export const SubpageMarksItsParent = meta.story({
    args: { pages: sampleMoveTargets, parent_id: sampleMoveTargets[1]?.page_id, onChangeParent: fn() },
})

export const SubpageMovesToItsHome = meta.story({
    args: { pages: sampleMoveTargets, parent_id: sampleMoveTargets[1]?.page_id },
})

export const UnderAPage = meta.story({
    args: { pages: sampleMoveTargets, onChangeParent: fn() },
})

export const LongTitleAndPath = meta.story({
    args: {
        pages: [
            {
                page_id: "01900000-0000-7000-8000-000000000031",
                title: "Quarterly mobile release readiness and rollback checklist",
                path: "Mobile handbook › Engineering practices and on-call policy › Release management",
            },
        ],
    },
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const NoMatch = meta.story({})

export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
})

export const Dark = meta.story({
    globals: { theme: "dark" },
})

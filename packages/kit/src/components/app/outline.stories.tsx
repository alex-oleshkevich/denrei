import { useState } from "react"
import { expect, fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { INTERACTION_BUDGET_MS, p95ToFrameReady } from "../../test/perf"
import { OutlineMinimap, type TocHeading } from "./outline"

const onJump = fn()

const headings: TocHeading[] = [
    { id: "freeze", level: 1, text: "Before the freeze" },
    { id: "branches", level: 2, text: "Cut the release branch" },
    { id: "notes", level: 3, text: "Write the notes" },
    { id: "ship", level: 1, text: "Ship it" },
]

const manyHeadings: TocHeading[] = Array.from({ length: 60 }, (_, index) => ({
    id: `heading-${index}`,
    level: ((index % 3) + 1) as 1 | 2 | 3,
    text: `Section ${index + 1}`,
}))

const meta = preview.meta({
    title: "Components/Outline minimap",
    tags: ["autodocs"],
    component: OutlineMinimap,
    args: { headings, active: "branches", onJump },
    render: function Render(args) {
        const [active, setActive] = useState(args.active)
        return (
            <div className="relative h-64 w-full max-w-md pl-4">
                <OutlineMinimap
                    {...args}
                    active={active}
                    onJump={(id) => {
                        args.onJump(id)
                        setActive(id)
                    }}
                />
            </div>
        )
    },
})

export const Default = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.tab()
        await userEvent.click(canvas.getByRole("button", { name: "Ship it" }))
        await expect(onJump).toHaveBeenCalledWith("ship")
        await expect(canvas.getByRole("button", { name: "Ship it" })).toHaveAttribute("aria-current", "location")
    },
})

export const NoActive = meta.story({ args: { active: undefined } })

export const NoHeadings = meta.story({
    args: { headings: [] },
    play: async ({ canvas }) => {
        await expect(canvas.queryByRole("navigation")).toBeNull()
    },
})

export const ManyHeadings = meta.story({ args: { headings: manyHeadings, active: "heading-4" } })

export const LongHeading = meta.story({
    args: {
        headings: [
            {
                id: "long",
                level: 2,
                text: "A heading so long that it can never fit inside the width of the outline panel",
            },
            ...headings,
        ],
    },
})

export const EmptyHeadingText = meta.story({ args: { headings: [{ id: "blank", level: 1, text: "" }, ...headings] } })

export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const first = await canvas.findByRole("button", { name: "Before the freeze", hidden: true })
        const p95 = await p95ToFrameReady({
            prepare: () => first.blur(),
            run: () => first.focus(),
        })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})

import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { ProgressRing } from "./progress-ring"

const meta = preview.meta({
    title: "Components/Progress ring",
    tags: ["autodocs"],
    component: ProgressRing,
    args: { value: 3, max: 8, label: "3 of 8" },
    render: (args) => <ProgressRing {...args} className="size-6" />,
})

export const Empty = meta.story({
    args: { value: 0, max: 8, label: "0 of 8" },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("img", { name: "0 of 8" })).toBeVisible()
    },
})

export const Partial = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("img", { name: "3 of 8" })).toBeVisible()
    },
})

export const Full = meta.story({ args: { value: 8, max: 8, label: "8 of 8" } })

export const NoItems = meta.story({
    args: { value: 0, max: 0, label: "0 of 0" },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("img", { name: "0 of 0" }).querySelectorAll("circle")).toHaveLength(1)
    },
})

export const Dark = meta.story({ ...Partial.input, globals: { theme: "dark" } })

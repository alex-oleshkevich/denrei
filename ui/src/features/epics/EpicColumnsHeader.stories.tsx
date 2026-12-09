import { expect, fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { EpicColumnsHeader } from "./EpicColumnsHeader"

const meta = preview.meta({
    title: "Blocks/Epics/Epic columns header",
    component: EpicColumnsHeader,
    args: { orderBy: "target", onOrder: fn() },
    decorators: [
        (Story) => (
            <div className="@container/panel w-full">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Target date" })).toHaveAttribute("aria-pressed", "true")
        await expect(canvas.getByRole("button", { name: "Name" })).toHaveAttribute("aria-pressed", "false")
    },
})

export const SortedByProgress = meta.story({
    args: { orderBy: "progress" },
    play: async ({ args, canvas, userEvent }) => {
        await expect(canvas.getByRole("button", { name: "Progress" })).toHaveAttribute("aria-pressed", "true")
        await userEvent.click(canvas.getByRole("button", { name: "Name" }))
        await expect(args.onOrder).toHaveBeenCalledWith("name")
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

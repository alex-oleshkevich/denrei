import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { ProgressBar } from "./progress-bar"

const meta = preview.meta({
    title: "Components/Progress bar",
    component: ProgressBar,
    tags: ["autodocs"],
    args: { label: "Progress" },
    decorators: [
        (Story) => (
            <div className="w-full max-w-xl">
                <Story />
            </div>
        ),
    ],
})

export const NoIssues = meta.story({
    args: { value: 0, max: 0, valueText: "No issues count toward progress" },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("progressbar", { name: "Progress" })).toHaveAttribute(
            "aria-valuetext",
            "No issues count toward progress",
        )
    },
})

export const NoneCompleted = meta.story({
    args: { value: 0, max: 5, valueText: "0 of 5 issues completed" },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("progressbar")).toHaveAttribute("aria-valuetext", "0 of 5 issues completed")
    },
})

export const Partial = meta.story({
    args: { value: 3, max: 8, valueText: "3 of 8 issues completed" },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("progressbar")).toHaveAttribute("aria-valuetext", "3 of 8 issues completed")
        await expect(canvas.queryByText(/\d/)).toBeNull()
    },
})

export const AllCompleted = meta.story({
    args: { value: 8, max: 8, valueText: "8 of 8 issues completed" },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("progressbar")).toHaveAttribute("aria-valuetext", "8 of 8 issues completed")
    },
})

export const Warning = meta.story({
    args: { value: 172, max: 200, valueText: "172k of 200k tokens", tone: "warning" },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("progressbar")).toHaveAttribute("aria-valuetext", "172k of 200k tokens")
    },
})

export const Danger = meta.story({
    args: { value: 200, max: 200, valueText: "200k of 200k tokens", tone: "danger" },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("progressbar")).toHaveAttribute("aria-valuetext", "200k of 200k tokens")
    },
})

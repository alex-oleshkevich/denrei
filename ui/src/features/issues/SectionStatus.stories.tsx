import { expect, fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { SectionStatus } from "./SectionStatus"

const meta = preview.meta({
    title: "Blocks/Issues/Section status",
    component: SectionStatus,
    args: { label: "comments", isLoading: false, hasError: false, onRetry: fn() },
})

export const Loading = meta.story({
    args: { isLoading: true },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("status")).toHaveTextContent("Loading comments…")
    },
})

export const ErrorWithRetry = meta.story({
    args: { hasError: true },
    play: async ({ canvas, userEvent, args }) => {
        await expect(canvas.getByRole("alert")).toHaveTextContent("Could not load comments.")
        await userEvent.click(canvas.getByRole("button", { name: "Retry" }))
        await expect(args.onRetry).toHaveBeenCalledOnce()
    },
})

import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { ContextRing } from "./ContextRing"

const meta = preview.meta({
    title: "Blocks/Sessions/ContextRing",
    component: ContextRing,
    tags: ["autodocs"],
    args: { context: { used_tokens: 31, window_tokens: 100 } },
})

export const Normal = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("img", { name: "Context 31%" })).toBeVisible()
    },
})

export const Warning = meta.story({
    args: { context: { used_tokens: 84, window_tokens: 100 } },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("img", { name: "Context 84%" })).toBeVisible()
    },
})

export const Full = meta.story({
    args: { context: { used_tokens: 97, window_tokens: 100 } },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("img", { name: "Context 97%" })).toBeVisible()
    },
})

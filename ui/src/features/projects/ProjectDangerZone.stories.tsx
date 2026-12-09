import { expect, fn, screen } from "storybook/test"
import preview from "../../../.storybook/preview"
import { ProjectDangerZone } from "./ProjectDangerZone"

const meta = preview.meta({
    component: ProjectDangerZone,
    title: "Blocks/Projects/Danger zone",
    args: { projectName: "Payments", onDelete: fn(async () => undefined) },
    decorators: [
        (Story) => (
            <div className="mx-auto w-full max-w-[688px] p-4">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("button", { name: "Delete…" })).toBeVisible()
    },
})

export const DialogOpen = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(await canvas.findByRole("button", { name: "Delete…" }))
        await expect(await screen.findByRole("heading", { name: "Delete Payments?" })).toBeVisible()
        await expect(screen.getByRole("button", { name: "Delete project" })).toBeDisabled()
    },
})

export const ConfirmsTheDelete = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.click(await canvas.findByRole("button", { name: "Delete…" }))
        await userEvent.type(await screen.findByLabelText(/Type .* to confirm/), "Payments")
        await userEvent.click(screen.getByRole("button", { name: "Delete project" }))
        await expect(args.onDelete).toHaveBeenCalledOnce()
    },
})

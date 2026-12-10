import { expect, fn, waitFor } from "storybook/test"
import { ApiError } from "@/lib/api"
import preview from "../../../.storybook/preview"
import { ProjectGeneralSettings } from "./ProjectGeneralSettings"
import type { ProjectData } from "./projects-data"

const project: ProjectData = { project_id: "p-api", key: "API", name: "API", hue: "teal" }

const meta = preview.meta({
    component: ProjectGeneralSettings,
    title: "Blocks/Projects/General settings",
    args: { project, onSave: fn(async () => undefined) },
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
        await expect(await canvas.findByLabelText("Key")).toHaveValue("API")
    },
})

export const Edited = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.type(await canvas.findByLabelText("Name"), " v2")
        await userEvent.click(canvas.getByRole("radio", { name: "pink" }))
        await userEvent.click(canvas.getByRole("button", { name: "Save" }))
        await expect(args.onSave).toHaveBeenCalledWith({ name: "API v2", key: "API", hue: "pink" })
    },
})

export const KeyError = meta.story({
    args: {
        onSave: async () => {
            throw new ApiError(422, "The key is invalid.", { key: "This key is already in use." })
        },
    },
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(await canvas.findByLabelText("Key"), "X")
        await userEvent.click(canvas.getByRole("button", { name: "Save" }))
        await waitFor(() => expect(canvas.getByText("This key is already in use.")).toBeVisible())
    },
})

export const Saving = meta.story({
    args: { onSave: () => new Promise(() => undefined) },
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(await canvas.findByLabelText("Name"), "!")
        await userEvent.click(canvas.getByRole("button", { name: "Save" }))
        await waitFor(() => expect(canvas.getByRole("button", { name: "Save" })).toBeDisabled())
    },
})

export const LongName = meta.story({
    args: { project: { ...project, name: "An extremely long project name that goes past the width of the card" } },
})

export const LongUnbrokenName = meta.story({
    args: { project: { ...project, name: "p".repeat(64) } },
})

import { expect, fn, waitFor } from "storybook/test"
import { ApiError } from "@/lib/api"
import preview from "../../../.storybook/preview"
import { WorkspaceNameScreen } from "./WorkspaceNameScreen"

const meta = preview.meta({
    component: WorkspaceNameScreen,
    args: { defaultName: "Alex's workspace", onSubmit: fn(async () => undefined) },
})

export const Default = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByLabelText("Workspace URL")).toHaveValue("alexs-workspace")
    },
})

/** The slug follows the name until the user edits the slug; after that the name leaves it alone. */
export const SlugFollowsName = meta.story({
    play: async ({ canvas, userEvent }) => {
        const name = canvas.getByLabelText("Workspace name")
        const slug = canvas.getByLabelText("Workspace URL")
        await userEvent.clear(name)
        await userEvent.type(name, "Acme Studio")
        await waitFor(() => expect(slug).toHaveValue("acme-studio"))

        await userEvent.clear(slug)
        await userEvent.type(slug, "acme")
        await userEvent.type(name, " Two")
        await expect(slug).toHaveValue("acme")
    },
})

export const SlugTaken = meta.story({
    args: {
        onSubmit: fn(async () => {
            throw new ApiError(422, "Invalid", { slug: "The slug has already been taken." })
        }),
    },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Create workspace" }))
        await expect(await canvas.findByText(/already been taken/)).toBeVisible()
    },
})

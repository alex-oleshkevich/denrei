import { expect, fn, within } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { WorkspaceSection } from "./WorkspaceSection"

const onChangeCloseDays = fn()

const meta = preview.meta({
    title: "Blocks/Settings/Workspace",
    component: WorkspaceSection,
    parameters: { layout: "padded" },
    args: { sessionCloseDays: 3, onChangeCloseDays },
    decorators: [
        (Story) => (
            <div className="max-w-2xl">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: /Close inactive sessions after: 3 days/ })).toBeVisible()
    },
})

export const ChangeDays = meta.story({
    play: async ({ canvas, userEvent }) => {
        onChangeCloseDays.mockClear()
        await userEvent.click(canvas.getByRole("button", { name: /Close inactive sessions after/ }))
        await userEvent.click(await within(document.body).findByText("14 days"))
        await expect(onChangeCloseDays).toHaveBeenCalledWith(14)
    },
})

export const SingleDay = meta.story({ args: { sessionCloseDays: 1 } })

export const Loading = meta.story({ args: { isLoading: true } })

export const Failed = meta.story({
    args: { error: "Could not load the workspace settings. Try again.", onRetry: fn() },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("alert")).toBeVisible()
        await expect(canvas.getByRole("button", { name: "Reload" })).toBeVisible()
    },
})

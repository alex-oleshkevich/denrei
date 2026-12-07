import { expect, fn, within } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { AgentsSection } from "./AgentsSection"

const longName = "Nightly dependency upgrade runner for the staging cluster in the eu-central region with a long name"
const onRemove = fn()

const meta = preview.meta({
    title: "Blocks/Settings/Agents",
    component: AgentsSection,
    parameters: { layout: "padded" },
    args: {
        agents: [
            { user_id: "a-builder", name: "Builder" },
            { user_id: "a-long", name: longName },
        ],
        canManage: true,
        onRemove,
    },
    decorators: [
        (Story) => (
            <div className="max-w-4xl">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Builder")).toBeVisible()
        await expect(canvas.getByText(longName)).toBeVisible()
    },
})

export const Empty = meta.story({
    args: { agents: [] },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Agents appear here when a runner connects.")).toBeVisible()
    },
})

export const Loading = meta.story({ args: { agents: [], isLoading: true } })

export const LoadError = meta.story({
    args: { agents: [], error: "Could not load agents. Try again." },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("alert")).toHaveTextContent("Could not load agents")
    },
})

export const RemoveAsks = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Actions for Builder" }))
        await userEvent.click(await within(document.body).findByRole("menuitem", { name: "Remove" }))
        await userEvent.click(await within(document.body).findByRole("button", { name: "Remove" }))
        await expect(onRemove).toHaveBeenCalledWith("a-builder")
    },
})

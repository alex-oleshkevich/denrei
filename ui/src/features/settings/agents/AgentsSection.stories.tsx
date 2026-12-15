import { expect, fn, screen, within } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { AgentsSection } from "./AgentsSection"

const longName = "Nightly dependency upgrade runner for the staging cluster in the eu-central region with a long name"
const fleetLabels = ["arch=arm64", "arch=x86_64", "gpu=a100", "os=linux", "os=macos", "team=infra", "team=web"]
const onRemove = fn()
const onCreate = fn(async (_name: string) => undefined)

const meta = preview.meta({
    title: "Blocks/Settings/Agents",
    component: AgentsSection,
    parameters: { layout: "padded" },
    args: {
        agents: [
            {
                user_id: "a-builder",
                name: "Builder",
                labels: ["arch=arm64", "os=macos", "team=infra"],
                state: "working",
            },
            { user_id: "a-reviewer", name: "Reviewer", labels: [] },
            { user_id: "a-fleet", name: "Fleet", labels: fleetLabels, state: "asking" },
            { user_id: "a-long", name: longName, labels: ["os=linux"], state: "starting" },
            { user_id: "a-docs", name: "Docs", labels: ["os=linux", "team=web"], state: "disconnected" },
            { user_id: "a-idle", name: "Idle one", labels: ["os=linux"], state: "idle" },
        ],
        canManage: true,
        onRemove,
        onCreate,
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
        await expect(canvas.getByText("Working")).toBeVisible()
        await expect(canvas.getByText("Asking")).toBeVisible()
    },
})

export const Empty = meta.story({
    args: { agents: [] },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("No agents yet")).toBeVisible()
        await expect(canvas.getByText("Add an agent, then sign a runner in as it.")).toBeVisible()
        await expect(canvas.getAllByRole("button", { name: "New agent" })).toHaveLength(2)
    },
})

export const NewAgent = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "New agent" }))
        await userEvent.type(await screen.findByLabelText("Name"), "Reviewer two")
        await userEvent.click(screen.getByRole("button", { name: "Create agent" }))
        await expect(onCreate).toHaveBeenCalledWith("Reviewer two")
    },
})

export const NewAgentFromEmptyState = meta.story({
    args: { agents: [] },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getAllByRole("button", { name: "New agent" })[1] as HTMLElement)
        await expect(await screen.findByRole("dialog", { name: "New agent" })).toBeVisible()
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

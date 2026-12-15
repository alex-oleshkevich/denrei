import { expect, fn, within } from "storybook/test"
import { sampleRunners } from "@/test/sample-data"
import preview from "../../../../.storybook/preview"
import { RunnersSection } from "./RunnersSection"

const longName = "nightly-dependency-upgrade-runner-for-the-staging-cluster-in-the-eu-central-region"
const onDelete = fn()
const onRetry = fn()

const meta = preview.meta({
    title: "Blocks/Runners/Runners",
    component: RunnersSection,
    parameters: { layout: "padded" },
    args: {
        workspace: "acme",
        runners: sampleRunners,
        canManage: true,
        appUrl: "https://denrei.dev",
        onRetry,
        onDelete,
    },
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
        await expect(canvas.getByText("laptop")).toBeVisible()
        await expect(canvas.getByText("ci-box-3")).toBeVisible()
        await expect(canvas.getByText("12m ago")).toBeVisible()
    },
})

export const FilteredByLabel = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "os=linux" }))
        await expect(canvas.queryByText("laptop")).toBeNull()
        await expect(canvas.getByText("ci-box-3")).toBeVisible()
        await expect(canvas.getByText("desk")).toBeVisible()
    },
})

export const NoMatch = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "os=macos" }))
        await userEvent.click(canvas.getByRole("button", { name: "team=web" }))
        await expect(canvas.getByText("No runners match")).toBeVisible()
        await userEvent.click(canvas.getByRole("button", { name: "Clear filters" }))
        await expect(canvas.getByText("laptop")).toBeVisible()
    },
})

export const Empty = meta.story({
    args: { runners: [] },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("No runners yet")).toBeVisible()
        await expect(canvas.getByRole("link", { name: "Add an agent" })).toHaveAttribute(
            "href",
            "/acme/settings/agents",
        )
        await expect(
            canvas.getByText(
                "denrei-runner login --url https://denrei.dev && denrei-runner run --url https://denrei.dev -- npx -y @agentclientprotocol/claude-agent-acp",
            ),
        ).toBeVisible()
        await expect(canvas.getByRole("button", { name: "Copy command" })).toBeVisible()
    },
})

export const Loading = meta.story({ args: { runners: [], isLoading: true } })

export const LoadError = meta.story({
    args: { runners: [], error: "Could not load runners. Try again." },
    play: async ({ canvas, userEvent }) => {
        await expect(canvas.getByRole("alert")).toHaveTextContent("Could not load runners")
        await userEvent.click(canvas.getByRole("button", { name: "Retry" }))
        await expect(onRetry).toHaveBeenCalled()
    },
})

export const LongNames = meta.story({
    args: {
        runners: sampleRunners.slice(0, 1).map((runner) => ({
            ...runner,
            name: longName,
            labels: { ...runner.labels, note: "a-very-long-label-value-that-keeps-going-until-it-truncates" },
        })),
    },
})

export const NonAdmin = meta.story({
    args: { canManage: false },
    play: async ({ canvas }) => {
        await expect(canvas.queryByRole("button", { name: "Actions for ci-box-3" })).toBeNull()
    },
})

export const DeleteAsks = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Actions for ci-box-3" }))
        await userEvent.click(await within(document.body).findByRole("menuitem", { name: "Delete" }))
        await userEvent.click(await within(document.body).findByRole("button", { name: "Delete" }))
        await expect(onDelete).toHaveBeenCalledWith("01900000-0000-7000-8000-0000000005a2")
    },
})

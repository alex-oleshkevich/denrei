import { ArrowLeft } from "lucide-react"
import { expect, fn, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { ErrorState, NotFoundState } from "./route-states"

const home = <a href="#inbox">Go to inbox</a>

const meta = preview.meta({
    component: NotFoundState,
    title: "Components/Route states",
    tags: ["autodocs"],
    args: { fullScreen: false, home },
})

export const NotFound = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Page not found")).toBeVisible()
        await expect(canvas.getByRole("link", { name: "Go to inbox" })).toHaveAttribute("href", "#inbox")
    },
})

// biome-ignore lint/a11y/useAnchorContent: the state renders the label inside the link
const reportsHome = <a href="#reports" />

export const NotFoundCustomLink = meta.story({
    args: { line: "Report not found", home: reportsHome, homeLabel: "Back to reports", homeIcon: <ArrowLeft /> },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("link", { name: "Back to reports" })).toBeVisible()
    },
})

export const NotFoundFullScreen = meta.story({ args: { fullScreen: true } })

const stack = `Error: Failed to load the workspace
    at loadWorkspace (src/routes/example.tsx:12:9)`

export const ErrorWithDetails = meta.story({
    render: (args) => <ErrorState {...args} message={stack} onReload={fn()} />,
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Reload" }))
        const details = canvas.getByRole("button", { name: "Error details" })
        await expect(details).toHaveAttribute("aria-expanded", "false")
        await userEvent.click(details)
        await waitFor(() => expect(canvas.getByText(/Failed to load the workspace/)).toBeVisible())
    },
})

export const ErrorNoMessage = meta.story({
    name: "Error without message",
    render: (args) => <ErrorState {...args} message="" onReload={fn()} />,
    play: async ({ canvas }) => {
        await expect(canvas.queryByRole("button", { name: "Error details" })).not.toBeInTheDocument()
    },
})

export const ErrorFullScreenDark = meta.story({
    name: "Error full screen (dark)",
    args: { fullScreen: true },
    globals: { theme: "dark" },
    render: (args) => <ErrorState {...args} message={stack} onReload={fn()} />,
})

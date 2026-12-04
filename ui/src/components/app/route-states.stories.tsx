import { expect, fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { ErrorState, NotFoundState } from "./route-states"

const home = <a href="#home">Go home</a>

/** Route-level fallbacks: "Page not found" and "Something went wrong", inside the panel or covering the window. */
const meta = preview.meta({ component: NotFoundState, args: { fullScreen: false, home } })

export const NotFound = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Page not found")).toBeVisible()
        await expect(canvas.getByRole("button", { name: "Go home" })).toHaveAttribute("href", "#home")
    },
})

/** Outside the app shell: covers the window on bg-frame. */
export const NotFoundFullScreen = meta.story({ args: { fullScreen: true } })

const stack = `TypeError: Cannot read properties of undefined (reading 'status')
    at IssueRow (src/components/app/list.tsx:212:31)
    at renderWithHooks (react-dom.development.js:15486:18)`

/** Reload runs `onReload`; "Error details" expands the message. */
export const ErrorWithDetails = meta.story({
    render: (args) => <ErrorState {...args} message={stack} onReload={fn()} />,
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Reload" }))
        const details = canvas.getByRole("button", { name: "Error details" })
        await expect(details).toHaveAttribute("aria-expanded", "false")
        await userEvent.click(details)
        await expect(await canvas.findByText(/Cannot read properties/)).toBeVisible()
    },
})

/** Without a message there is no details block. */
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

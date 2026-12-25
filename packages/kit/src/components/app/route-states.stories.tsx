import { ArrowLeft } from "lucide-react"
import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { ErrorState, NotFoundState } from "./route-states"

const home = <a href="#overview">Go to Overview</a>

const meta = preview.meta({
    component: NotFoundState,
    title: "Components/Route states",
    tags: ["autodocs"],
    args: { fullScreen: false, home },
})

export const NotFound = meta.story({})

// biome-ignore lint/a11y/useAnchorContent: the state renders the label inside the link
const reportsHome = <a href="#reports" />

export const NotFoundCustomLink = meta.story({
    args: { line: "Report not found", home: reportsHome, homeLabel: "Back to reports", homeIcon: <ArrowLeft /> },
})

export const NotFoundFullScreen = meta.story({ args: { fullScreen: true } })

const stack = `Error: Failed to load the workspace
    at loadWorkspace (src/routes/example.tsx:12:9)`

export const ErrorWithDetails = meta.story({
    render: (args) => <ErrorState {...args} message={stack} onReload={fn()} />,
})

export const ErrorNoMessage = meta.story({
    name: "Error without message",
    render: (args) => <ErrorState {...args} message="" onReload={fn()} />,
})

export const ErrorFullScreenDark = meta.story({
    name: "Error full screen (dark)",
    args: { fullScreen: true },
    globals: { theme: "dark" },
    render: (args) => <ErrorState {...args} message={stack} onReload={fn()} />,
})

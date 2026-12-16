import preview from "../../../.storybook/preview"
import { ConnectAgent } from "./ConnectAgent"

const meta = preview.meta({
    title: "Blocks/Connect/ConnectAgent",
    component: ConnectAgent,
    args: { appUrl: "https://denrei.example" },
})

export const ClaudeCode = meta.story({})

export const ProjectUrlHint = meta.story({})

export const Codex = meta.story({})

export const Other = meta.story({})

export const Keyboard = meta.story({})

export const LongUrl = meta.story({
    args: {
        appUrl: "https://a-very-long-workspace-name.denrei-self-hosted.internal.example-company-domain.example.com",
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const PerfSwitchTab = meta.story({
    tags: ["perf", "!dev"],
})

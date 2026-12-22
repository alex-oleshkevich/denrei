import { fn } from "storybook/test"
import { sampleMcpServers } from "@/test/sample-data"
import preview from "../../../../.storybook/preview"
import { McpServerTools } from "./McpServerTools"

const { tools } = sampleMcpServers[0]

const meta = preview.meta({
    title: "Blocks/Settings/McpServerTools",
    component: McpServerTools,
    parameters: { layout: "padded" },
    args: {
        allTools: false,
        tools,
        onAllToolsChange: fn(),
        onToolToggle: fn(),
    },
    decorators: [
        (Story) => (
            <div className="max-w-4xl">
                <Story />
            </div>
        ),
    ],
})

export const Automatic = meta.story({
    args: { allTools: true },
})

export const Manual = meta.story({
    args: { allTools: false },
})

export const Empty = meta.story({
    args: { tools: [] },
})

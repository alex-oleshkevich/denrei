import preview from "../../../.storybook/preview"
import { ConnectAgent } from "./ConnectAgent"

const meta = preview.meta({
    title: "Blocks/Connect/ConnectAgent",
    component: ConnectAgent,
    args: { mcpUrl: "https://denrei.example/mcp" },
})

export const Default = meta.story()

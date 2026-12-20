import { fn } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { AddMcpServerDialog } from "./AddMcpServerDialog"

const meta = preview.meta({
    title: "Blocks/Settings/AddMcpServerDialog",
    component: AddMcpServerDialog,
    parameters: { layout: "centered" },
    args: {
        open: true,
        onOpenChange: fn(),
        onSubmit: fn(),
    },
})

export const NoneAuth = meta.story({})

export const OAuthWithRegistration = meta.story({
    args: {
        supportsDynamicRegistration: true,
        initialValues: {
            name: "Linear",
            handle: "linear",
            url: "https://mcp.linear.app/sse",
            auth: "oauth",
        },
    },
})

export const OAuthWithoutRegistration = meta.story({
    args: {
        supportsDynamicRegistration: false,
        initialValues: {
            name: "GitHub",
            handle: "github",
            url: "https://api.githubcopilot.com/mcp/",
            auth: "oauth",
        },
    },
})

export const HeadersAuth = meta.story({
    args: {
        initialValues: {
            name: "Internal Search",
            handle: "internal-search",
            url: "https://search.example.com/mcp",
            auth: "headers",
            headers: [
                { name: "Authorization", value: "" },
                { name: "X-Workspace-Key", value: "" },
            ],
        },
    },
})

export const InvalidHandle = meta.story({
    args: {
        initialValues: {
            name: "GitHub",
            handle: "GitHub_1",
            url: "https://api.githubcopilot.com/mcp/",
        },
    },
})

export const ReservedHandle = meta.story({
    args: {
        initialValues: {
            name: "Denrei",
            handle: "denrei",
            url: "https://denrei.dev/mcp",
        },
    },
})

export const HttpUrl = meta.story({
    args: {
        initialValues: {
            name: "Local MCP",
            handle: "local-mcp",
            url: "http://mcp.example.com/sse",
        },
    },
})

export const ReservedHeader = meta.story({
    args: {
        initialValues: {
            name: "Internal Search",
            handle: "internal-search",
            url: "https://search.example.com/mcp",
            auth: "headers",
            headers: [{ name: "Host", value: "" }],
        },
    },
})

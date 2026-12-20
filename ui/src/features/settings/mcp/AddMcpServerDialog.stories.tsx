import { fn } from "storybook/test"
import { longServerName, longServerUrl } from "@/test/mcp-samples"
import preview from "../../../../.storybook/preview"
import { AddMcpServerDialog } from "./AddMcpServerDialog"

const recordSubmit = fn().mockName("onSubmit")

const meta = preview.meta({
    title: "Blocks/Settings/AddMcpServerDialog",
    component: AddMcpServerDialog,
    parameters: { layout: "centered" },
    args: {
        onClose: fn(),
        // The action log keeps only non-secret fields, never client secrets or header values.
        onSubmit: ({ name, handle, url, auth_kind }) => recordSubmit({ name, handle, url, auth_kind }),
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
            auth_kind: "oauth",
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
            auth_kind: "oauth",
        },
    },
})

export const HeadersAuth = meta.story({
    args: {
        initialValues: {
            name: "Internal Search",
            handle: "internal-search",
            url: "https://search.example.com/mcp",
            auth_kind: "headers",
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
            auth_kind: "headers",
            headers: [{ name: "Host", value: "" }],
        },
    },
})

export const DuplicateHeader = meta.story({
    args: {
        initialValues: {
            name: "Internal Search",
            handle: "internal-search",
            url: "https://search.example.com/mcp",
            auth_kind: "headers",
            headers: [
                { name: "Authorization", value: "" },
                { name: "authorization", value: "" },
            ],
        },
    },
})

export const LongContent = meta.story({
    args: {
        initialValues: {
            name: longServerName,
            handle: "release-orchestration",
            url: longServerUrl,
            auth_kind: "headers",
            headers: Array.from({ length: 12 }, (_, index) => ({
                name: `X-Enterprise-Gateway-Routing-Credential-${index + 1}`,
                value: "sk_live_0123456789abcdefghijklmnopqrstuvwxyz0123456789abcdefghijklmnopqrstuvwxyz",
            })),
        },
    },
})

export const Submitting = meta.story({
    args: {
        isSubmitting: true,
        initialValues: {
            name: "Linear",
            handle: "linear",
            url: "https://mcp.linear.app/sse",
            auth_kind: "oauth",
        },
    },
})

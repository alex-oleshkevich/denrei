import { fn } from "storybook/test"
import { ApiError } from "@/lib/api"
import preview from "../../../../.storybook/preview"
import { AddMcpServerDialog, McpClientDialog, McpHeadersDialog } from "./mcp-dialogs"

const dialogArgs = { name: "Internal Search", onClose: fn(), onSubmit: fn() }

/** Add a server, and reconnect one with an OAuth client or with its headers. */
const meta = preview.meta({
    title: "Blocks/Settings/MCP server dialogs",
    component: AddMcpServerDialog,
    parameters: { layout: "centered" },
    args: { onClose: fn(), onSubmit: fn() },
})

export const AddServer = meta.story({})

export const AddWithHeaders = meta.story({ args: { defaultAuthKind: "headers" } })

export const AddServerErrors = meta.story({
    args: {
        error: new ApiError(422, "Invalid", {
            handle: "Another MCP server already uses this handle.",
            url: "The URL points to a private network.",
        }),
    },
})

export const Adding = meta.story({ args: { isSubmitting: true } })

export const ReconnectWithClient = meta.story({ render: () => <McpClientDialog {...dialogArgs} /> })

export const ReconnectWithHeaders = meta.story({ render: () => <McpHeadersDialog {...dialogArgs} /> })

export const ReconnectHeadersError = meta.story({
    render: () => (
        <McpHeadersDialog
            {...dialogArgs}
            error={new ApiError(422, "Invalid", { headers: "Denrei sets some header names itself. Pick another one." })}
        />
    ),
})

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const MobileClient = meta.story({
    globals: { viewport: { value: "mobile1", isRotated: false } },
    render: () => <McpClientDialog {...dialogArgs} />,
})

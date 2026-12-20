import { fn } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { GithubSection } from "./GithubSection"

const meta = preview.meta({
    title: "Blocks/Settings/GitHub",
    component: GithubSection,
    parameters: { layout: "padded" },
    args: {
        accounts: [
            { code_host_id: "1", account_name: "northstar-labs", state: "active" },
            { code_host_id: "2", account_name: "jordan-lee", state: "suspended" },
            { code_host_id: "3", account_name: "acme-archive", state: "disconnected" },
        ],
        isConfigured: true,
        onRetry: fn(),
        onConnect: fn(),
        onSignIn: fn(),
        onDisconnect: fn(),
    },
    decorators: [
        (Story) => (
            <div className="max-w-2xl">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story()

export const Connecting = meta.story({ args: { accounts: [], isStarting: true } })

export const ActionError = meta.story({
    args: { actionError: "Could not reach the server. Check your connection and try again." },
})

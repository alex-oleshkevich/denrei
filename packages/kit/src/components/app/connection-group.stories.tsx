import { CircleCheck, CirclePause, Unplug } from "lucide-react"
import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Button } from "../ui/button"
import { ConfirmDialog } from "./confirm-dialog"
import { ConnectionGroup } from "./connection-group"
import { Pill } from "./pills"

const northstar = { account_id: "northstar", name: "northstar-labs" }
const disconnectDialog = {
    title: "Disconnect northstar-labs?",
    description:
        "Denrei stops reading its pull requests. Linked pull requests stay on their issues with their last known state. The app stays installed on GitHub.",
    confirmLabel: "Disconnect",
    onConfirm: fn(),
}
const connected = <Pill icon={<CircleCheck className="text-status-completed" />}>Connected</Pill>

const meta = preview.meta({
    title: "Components/Connection Group",
    component: ConnectionGroup,
    tags: ["autodocs"],
    args: { accounts: [] },
})

export const NotConnected = meta.story({
    args: { fallback: <p className="p-4 text-fg-secondary text-ui">No connected accounts.</p> },
})

export const Connected = meta.story({
    args: {
        accounts: [
            {
                ...northstar,
                status: connected,
                action: (
                    <ConfirmDialog {...disconnectDialog}>
                        <Button variant="destructive" aria-label="Disconnect northstar-labs">
                            Disconnect
                        </Button>
                    </ConfirmDialog>
                ),
            },
            { account_id: "jordan", name: "jordan-lee", status: connected },
        ],
    },
})

export const DisconnectDialog = meta.story({
    args: {
        accounts: [
            {
                ...northstar,
                status: connected,
                action: <ConfirmDialog {...disconnectDialog} open onOpenChange={fn()} />,
            },
        ],
    },
})

export const Suspended = meta.story({
    args: { accounts: [{ ...northstar, status: <Pill icon={<CirclePause />}>Suspended</Pill> }] },
})

export const Disconnected = meta.story({
    args: { accounts: [{ ...northstar, status: <Pill icon={<Unplug />}>Disconnected</Pill> }] },
})

export const Loading = meta.story({
    args: {
        fallback: (
            <p role="status" className="p-4 text-fg-secondary text-ui">
                Loading connections…
            </p>
        ),
    },
})

export const ErrorState = meta.story({
    name: "Error",
    args: {
        fallback: (
            <div className="flex flex-wrap items-center gap-3 p-4 text-ui">
                <p role="alert" className="text-error">
                    Could not load connections.
                </p>
                <Button variant="outline">Retry</Button>
            </div>
        ),
    },
})

export const AppNotConfigured = meta.story({
    args: {
        fallback: (
            <p className="p-4 text-fg-secondary text-ui">
                This Denrei has no GitHub App yet. Add the GITHUB_APP_ values to the environment.
            </p>
        ),
    },
})

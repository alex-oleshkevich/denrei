import preview from "../../../.storybook/preview"
import { Button } from "../ui/button"
import { ConnectFlow } from "./connect-flow"

const meta = preview.meta({
    title: "Components/Connect Flow",
    component: ConnectFlow,
    tags: ["autodocs"],
})

export const InProgress = meta.story({
    args: { state: "pending", title: "Connecting GitHub…", description: "Checking access to your installation." },
})

export const Success = meta.story({
    args: {
        state: "success",
        title: "GitHub is connected",
        description: "Connected to northstar-labs.",
        actions: <Button>Done</Button>,
    },
})

export const ErrorState = meta.story({
    name: "Error",
    args: {
        state: "error",
        title: "Could not connect GitHub",
        description: "GitHub could not complete the connection. Try again.",
        actions: <Button>Try again</Button>,
    },
})

export const InstallationForbidden = meta.story({
    args: {
        ...ErrorState.input.args,
        description: "This GitHub installation does not belong to your GitHub account.",
    },
})

export const InstallationAlreadyConnected = meta.story({
    args: {
        ...ErrorState.input.args,
        description: "This GitHub installation is connected to another workspace.",
    },
})

export const Expired = meta.story({
    args: { ...ErrorState.input.args, description: "Your connection request expired. Try again." },
})

export const RequestSent = meta.story({
    args: {
        state: "request-sent",
        title: "Request sent",
        description: "GitHub sent your request to an organization owner. When they approve, click Sign in with GitHub.",
        actions: <Button>Back to integration</Button>,
    },
})

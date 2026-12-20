import { CircleCheck, GitFork, LoaderCircle } from "lucide-react"
import preview from "../../../.storybook/preview"
import { Button } from "../ui/button"
import { IntegrationHeader } from "./integration-header"
import { Pill } from "./pills"

const meta = preview.meta({
    title: "Components/Integration Header",
    component: IntegrationHeader,
    tags: ["autodocs"],
    args: {
        logo: <GitFork />,
        name: "GitHub",
        actions: (
            <>
                <Button>Connect GitHub</Button>
                <Button variant="outline">Sign in with GitHub</Button>
            </>
        ),
    },
})

export const NotConnected = meta.story({
    args: { status: <Pill>Not connected</Pill> },
})

export const Connecting = meta.story({
    args: {
        status: (
            <Pill role="status" icon={<LoaderCircle className="motion-safe:animate-spin" />}>
                Connecting
            </Pill>
        ),
        actions: (
            <>
                <Button disabled>Connect GitHub</Button>
                <Button disabled variant="outline">
                    Sign in with GitHub
                </Button>
            </>
        ),
    },
})

export const Connected = meta.story({
    args: { status: <Pill icon={<CircleCheck className="text-status-completed" />}>Connected</Pill> },
})

import preview from "../../../.storybook/preview"
import { PresenceLabel } from "./presence"

const meta = preview.meta({
    title: "Components/PresenceLabel",
    tags: ["autodocs"],
    component: PresenceLabel,
    args: { state: "idle" },
})

export const Starting = meta.story({ args: { state: "starting" } })

export const Idle = meta.story({ args: { state: "idle" } })

export const Working = meta.story({ args: { state: "working" } })

export const Asking = meta.story({ args: { state: "asking" } })

export const Disconnected = meta.story({ args: { state: "disconnected", since: "12 min ago" } })

export const LongSince = meta.story({
    args: { state: "disconnected", since: "since the host restarted after a very long maintenance window" },
    render: (args) => (
        <div className="w-60">
            <PresenceLabel {...args} />
        </div>
    ),
})

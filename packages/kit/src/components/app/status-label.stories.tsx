import { CheckCircle2, CircleDashed, CircleX, TriangleAlert } from "lucide-react"
import preview from "../../../.storybook/preview"
import { StatusLabel } from "./status-label"

const meta = preview.meta({
    title: "Components/Status label",
    tags: ["autodocs"],
    component: StatusLabel,
    args: { icon: CheckCircle2, label: "Connected", iconClassName: "text-hue-green-solid" },
})

export const Success = meta.story({})

export const Neutral = meta.story({ args: { icon: CircleDashed, label: "Off", iconClassName: "text-fg-tertiary" } })

export const Warning = meta.story({
    args: { icon: TriangleAlert, label: "Reconnect needed", iconClassName: "text-hue-orange-solid" },
})

export const ErrorStatus = meta.story({
    name: "Error",
    args: { icon: CircleX, label: "Unreachable", iconClassName: "text-error" },
})

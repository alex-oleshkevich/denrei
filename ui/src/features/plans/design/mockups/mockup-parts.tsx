import { CircleAlert, CircleCheck, Monitor, Smartphone, Tablet } from "lucide-react"
import { DEVICE_SIZE, type Device, type Mockup } from "../design-types"
import { approvalOf } from "./mockups-search"

const DEVICE_ICON = { phone: Smartphone, tablet: Tablet, desktop: Monitor }

export type DeviceIconProps = { device: Device }

export function DeviceIcon({ device }: DeviceIconProps) {
    const Icon = DEVICE_ICON[device]
    return <Icon role="img" aria-label={DEVICE_SIZE[device].label} className="size-3.5 shrink-0 text-fg-tertiary" />
}

export type ApprovalMarkProps = { mockup: Pick<Mockup, "approved_version" | "is_changed_since_approval"> }

/** Nothing for a screen that nobody approved. */
export function ApprovalMark({ mockup }: ApprovalMarkProps) {
    const approval = approvalOf(mockup)
    if (approval === "open") return null

    return (
        <span className="flex shrink-0 items-center gap-1 whitespace-nowrap text-fg-secondary text-meta">
            {approval === "approved" ? (
                <CircleCheck aria-hidden className="size-3.5 text-hue-green-solid" />
            ) : (
                <CircleAlert aria-hidden className="size-3.5 text-hue-amber-solid" />
            )}
            {approval === "approved" ? (
                "Approved"
            ) : (
                <span>
                    Changed<span className="@max-md/panel:sr-only"> since approval</span>
                </span>
            )}
        </span>
    )
}

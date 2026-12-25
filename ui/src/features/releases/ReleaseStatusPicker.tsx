import type { PickerBaseProps } from "@denrei/kit/components/app/pickers"
import { memo, useMemo } from "react"
import { StatusPicker } from "@/features/issues/StatusPicker"
import { isOpenRelease, type ReleaseStage, type ReleaseStatusData } from "./release-parts"

export type ReleaseStatusPickerProps = PickerBaseProps & {
    value: string
    statuses: readonly ReleaseStatusData[]
    stage: ReleaseStage
    wasReleased: boolean
    onChange: (status_id: string) => void
    onRelease: () => void
}

// The server's rules: src/actions/releases.rs, check_stage_change.
function isAllowed(to: ReleaseStage, from: ReleaseStage, wasReleased: boolean) {
    if (to === "released") return isOpenRelease({ stage: from })
    if (to === "canceled") return isOpenRelease({ stage: from }) && !wasReleased
    return to === "planning" || from !== "canceled"
}

export const ReleaseStatusPicker = memo(function ReleaseStatusPicker({
    value,
    statuses,
    stage,
    wasReleased,
    onChange,
    onRelease,
    ...props
}: ReleaseStatusPickerProps) {
    const offered = useMemo(
        () => statuses.filter((status) => status.id === value || isAllowed(status.stage, stage, wasReleased)),
        [statuses, value, stage, wasReleased],
    )
    return (
        <StatusPicker
            {...props}
            value={value}
            statuses={offered}
            onChange={(status_id) => {
                const isRelease = offered.some((status) => status.id === status_id && status.stage === "released")
                if (isRelease) onRelease()
                else onChange(status_id)
            }}
        />
    )
})

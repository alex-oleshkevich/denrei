import {
    type PickerBaseProps,
    PickerList,
    type PickerOption,
    PickerPopover,
    usePickerOpen,
} from "@denrei/kit/components/app/pickers"
import { formatShortDay } from "@denrei/kit/lib/dates"
import { memo, useMemo } from "react"
// Not the releases index: it exports components that import this feature.
import { RELEASE_STAGE, releaseLabel } from "@/features/releases/release-parts"
import type { ReleaseView } from "@/features/releases/releases-data"

const NO_RELEASE = "__none"
const OPEN_STAGES = ["in_progress", "planned"] as const

export const isOpenRelease = ({ stage }: Pick<ReleaseView, "stage">) => OPEN_STAGES.some((open) => open === stage)

export type ReleasePickerProps = PickerBaseProps & {
    /** `null` is "No release"; `undefined` is not chosen yet. */
    value: string | null | undefined
    releases: readonly ReleaseView[]
    onChange: (release_id: string | null) => void
}

export const ReleasePicker = memo(function ReleasePicker({
    value,
    releases,
    onChange,
    children,
    open,
    onOpenChange,
    hotkey,
    align,
    side,
}: ReleasePickerProps) {
    const [isOpen, setOpen] = usePickerOpen(open, onOpenChange)
    const options = useMemo<PickerOption[]>(
        () => [
            { value: NO_RELEASE, label: "No release" },
            ...OPEN_STAGES.flatMap((stage) =>
                releases
                    .filter((release) => release.stage === stage)
                    .map((release) => ({
                        value: release.release_id,
                        label: releaseLabel(release),
                        group: RELEASE_STAGE[stage].name,
                        meta: release.target_date && formatShortDay(release.target_date),
                    })),
            ),
        ],
        [releases],
    )
    return (
        <PickerPopover
            title="Release"
            trigger={children}
            open={isOpen}
            onOpenChange={setOpen}
            align={align}
            side={side}
        >
            <PickerList
                options={options}
                isSelected={(id) => (id === NO_RELEASE ? value === null : id === value)}
                onSelect={(id) => {
                    setOpen(false)
                    const next = id === NO_RELEASE ? null : id
                    if (next !== value) onChange(next)
                }}
                placeholder="Set release…"
                hotkey={hotkey}
            />
        </PickerPopover>
    )
})

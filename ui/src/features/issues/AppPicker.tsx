import {
    type PickerBaseProps,
    PickerList,
    type PickerOption,
    PickerPopover,
    usePickerOpen,
} from "@denrei/kit/components/app/pickers"
import { memo, useMemo } from "react"
import type { AppView } from "@/features/apps"

export const appNames = (app_ids: readonly string[], apps: readonly AppView[]) =>
    apps
        .filter((app) => app_ids.includes(app.app_id))
        .map((app) => app.name)
        .join(", ")

export type AppPickerProps = PickerBaseProps & {
    value: readonly string[]
    apps: readonly AppView[]
    onChange: (app_ids: string[]) => void
}

export const AppPicker = memo(function AppPicker({
    value,
    apps,
    onChange,
    children,
    open,
    onOpenChange,
    hotkey,
    align,
    side,
}: AppPickerProps) {
    const [isOpen, setOpen] = usePickerOpen(open, onOpenChange)
    const options = useMemo<PickerOption[]>(() => apps.map((app) => ({ value: app.app_id, label: app.name })), [apps])
    return (
        <PickerPopover title="Apps" trigger={children} open={isOpen} onOpenChange={setOpen} align={align} side={side}>
            <PickerList
                options={options}
                isSelected={(app_id) => value.includes(app_id)}
                onSelect={(app_id) =>
                    onChange(value.includes(app_id) ? value.filter((id) => id !== app_id) : [...value, app_id])
                }
                placeholder="Change apps…"
                hotkey={hotkey}
                emptyText={apps.length ? "No apps found" : "This project has no apps"}
            />
        </PickerPopover>
    )
})

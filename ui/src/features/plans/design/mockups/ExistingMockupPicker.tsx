import { PickerList, PickerPopover } from "@denrei/kit/components/app/pickers"
import { useMockupList } from "./mockup-queries"

export type ExistingMockupPickerProps = {
    workspace: string
    onPick: (mockup_id: string) => void
    onClose: () => void
}

export function ExistingMockupPicker({ workspace, onPick, onClose }: ExistingMockupPickerProps) {
    return (
        <PickerPopover open onOpenChange={(isOpen) => !isOpen && onClose()} title="Existing mockup">
            <ScreenList workspace={workspace} onPick={onPick} />
        </PickerPopover>
    )
}

function ScreenList({ workspace, onPick }: Pick<ExistingMockupPickerProps, "workspace" | "onPick">) {
    const { mockups, error } = useMockupList(workspace)
    const options = (mockups ?? [])
        .filter(({ kind }) => kind === "screen")
        .map(({ mockup_id, name, key }) => ({
            value: mockup_id,
            label: name,
            meta: key,
            keywords: key ? [key] : [],
        }))
    const emptyText =
        error ?? (!mockups ? "Loading mockups…" : options.length === 0 ? "No mockups yet" : "No mockups match")

    return (
        <PickerList
            options={options}
            isSelected={() => false}
            onSelect={onPick}
            placeholder="Find a mockup by name or key…"
            emptyText={emptyText}
        />
    )
}

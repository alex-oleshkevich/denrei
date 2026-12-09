import {
    type PickerBaseProps,
    PickerList,
    type PickerOption,
    PickerPopover,
    usePickerOpen,
} from "@denrei/kit/components/app/pickers"
import { memo, useMemo } from "react"

const WIKI_VALUE = "__wiki"
const PAGE_PREFIX = "page:"

export type MoveToPage = { page_id: string; title: string; path?: string }

export type MoveToPickerProps = PickerBaseProps & {
    homes: readonly { project_id: string | null; label: string }[]
    pages?: readonly MoveToPage[]
    value: string | null
    parent_id?: string | null
    onChange: (project_id: string | null) => void
    onChangeParent?: (page_id: string) => void
}

export const MoveToPicker = memo(function MoveToPicker({
    homes,
    pages = [],
    value,
    parent_id = null,
    onChange,
    onChangeParent,
    children,
    open,
    onOpenChange,
    hotkey,
    align,
    restoreFocus,
    side,
}: MoveToPickerProps) {
    const [isOpen, setOpen] = usePickerOpen(open, onOpenChange)
    const options = useMemo<PickerOption[]>(
        () => [
            ...homes.map((home) => ({ value: home.project_id ?? WIKI_VALUE, label: home.label, group: "Homes" })),
            ...pages.map((page) => ({
                value: PAGE_PREFIX + page.page_id,
                label: page.title || "Untitled",
                group: "Under a page",
                description: page.path,
            })),
        ],
        [homes, pages],
    )
    const current = parent_id ? PAGE_PREFIX + parent_id : (value ?? WIKI_VALUE)
    return (
        <PickerPopover
            trigger={children}
            open={isOpen}
            onOpenChange={setOpen}
            align={align}
            side={side}
            restoreFocus={restoreFocus}
        >
            <PickerList
                options={options}
                isSelected={(option) => option === current}
                onSelect={(option) => {
                    setOpen(false)
                    if (option === current) return
                    if (option.startsWith(PAGE_PREFIX)) onChangeParent?.(option.slice(PAGE_PREFIX.length))
                    else onChange(option === WIKI_VALUE ? null : option)
                }}
                placeholder="Move to…"
                hotkey={hotkey}
                emptyText="No homes found"
            />
        </PickerPopover>
    )
})

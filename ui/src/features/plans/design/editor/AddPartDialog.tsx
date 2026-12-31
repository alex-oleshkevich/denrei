import { PickerList, paletteDialogClass } from "@denrei/kit/components/app/pickers"
import { Dialog, DialogContent, DialogTitle } from "@denrei/kit/components/ui/dialog"
import { mobileSheetBackdrop } from "@denrei/kit/components/ui/mobile-sheet"
import { cn } from "@denrei/kit/lib/utils"
import { useMemo, useState } from "react"
import type { Mockup } from "../design-types"
import { componentChoices, searchChoices } from "./component-search"

export type AddPartDialogProps = {
    /** Such as “Add below”. */
    title: string
    components: readonly Mockup[]
    onAdd: (type: string) => void
    onClose: () => void
}

/** Finds a component by typing, for a person who adds with the keyboard. */
export function AddPartDialog({ title, components, onAdd, onClose }: AddPartDialogProps) {
    const [search, setSearch] = useState("")
    const choices = useMemo(() => componentChoices(components), [components])
    const options = useMemo(
        () =>
            searchChoices(choices, search).map(({ type, label, icon: Icon, group }) => ({
                value: type,
                label,
                group: search.trim() ? undefined : group,
                icon: <Icon aria-hidden className="text-fg-tertiary" />,
            })),
        [choices, search],
    )

    return (
        <Dialog open onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DialogContent
                showCloseButton={false}
                overlayClassName={mobileSheetBackdrop}
                finalFocus={false}
                className={cn(paletteDialogClass, "[--available-height:56vh]")}
            >
                <DialogTitle className="sr-only">{title}</DialogTitle>
                <div
                    className="contents"
                    onInput={(event) => {
                        if (event.target instanceof HTMLInputElement) setSearch(event.target.value)
                    }}
                >
                    <PickerList
                        options={options}
                        isSelected={() => false}
                        onSelect={onAdd}
                        placeholder={`${title}…`}
                        emptyText="No component found"
                        shouldFilter={false}
                    />
                </div>
            </DialogContent>
        </Dialog>
    )
}

import { PickerList, PickerPopover } from "@denrei/kit/components/app/pickers"
import { memo } from "react"
import { useBoard, useBoardUi } from "../board-ui"
import { NEW_PAGE } from "./board-pages"

/** Asks for the page to open, or the one that the selection moves to. */
export const PagePicker = memo(function PagePicker() {
    const board = useBoard()
    const { ui, boardPages } = board
    const purpose = useBoardUi((state) => state.pagePicker)
    const isMove = purpose === "move"
    const title = isMove ? "Move to board page" : "Go to board page"
    const close = () => ui.set({ pagePicker: undefined })
    const open_id = board.page().page_id
    const pages = board.pages().map(({ page_id: value, name: label }) => ({ value, label }))

    return (
        <PickerPopover
            trigger={
                <button type="button" tabIndex={-1} aria-label={title} className="absolute size-0 overflow-hidden" />
            }
            open={purpose !== undefined}
            onOpenChange={(isOpen) => !isOpen && close()}
            title={title}
        >
            <PickerList
                options={
                    isMove
                        ? [...pages.filter(({ value }) => value !== open_id), { value: NEW_PAGE, label: "New page" }]
                        : pages
                }
                isSelected={(value) => !isMove && value === open_id}
                onSelect={(value) => {
                    close()
                    if (isMove) boardPages.moveSelection(value)
                    else boardPages.open(value)
                }}
                placeholder={`${title}…`}
            />
        </PickerPopover>
    )
})

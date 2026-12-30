import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { cn } from "@denrei/kit/lib/utils"
import { ChevronDown, Files } from "lucide-react"
import { type CommandContext, commandActions } from "@/commands"
import { BOARD_PAGE_COMMAND_IDS } from "@/commands/plan-board-commands"
import { useBoard } from "../board-ui"

export type PagesMenuProps = {
    getContext: () => CommandContext
    /** The name of the open page, when there is another one. */
    openName: string | undefined
}

/** The pages of the board. */
export function PagesMenu({ getContext, openName }: PagesMenuProps) {
    const board = useBoard()

    return (
        <RowMenu
            label={openName ? `Pages, ${openName} is open` : "Pages"}
            title="Pages"
            className={cn(
                "text-fg-secondary",
                openName && "@2xl/toolbar:w-auto @2xl/toolbar:gap-1.5 @2xl/toolbar:px-2",
            )}
            getActions={() => [
                ...board.pages().map(({ page_id, name: label }) => ({
                    id: page_id,
                    label,
                    checked: page_id === board.page().page_id,
                    movesFocus: true,
                    onSelect: () => board.boardPages.open(page_id),
                })),
                { type: "separator" as const, id: "pages-end" },
                ...commandActions(BOARD_PAGE_COMMAND_IDS, { workspace: board.workspace, ...getContext() }),
            ]}
        >
            <Files />
            {openName && (
                <span className="hidden @2xl/toolbar:contents">
                    <span className="max-w-32 truncate">{openName}</span>
                    <ChevronDown />
                </span>
            )}
        </RowMenu>
    )
}

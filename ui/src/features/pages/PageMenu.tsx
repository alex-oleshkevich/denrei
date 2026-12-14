import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { memo } from "react"
import { type CommandContext, commandActions } from "@/commands"

const PAGE_MENU_IDS = [
    "rename-page",
    "new-subpage",
    "duplicate-page",
    "page-move-to",
    "copy-page-link",
    "go-page",
    "page-full-width",
    "page-trash",
]

export type PageMenuProps = { workspace: string; commands: NonNullable<CommandContext["page"]> }

export const PageMenu = memo(function PageMenu({ workspace, commands }: PageMenuProps) {
    return (
        <RowMenu
            getActions={() => commandActions(PAGE_MENU_IDS, { workspace, page: commands })}
            label="Page actions"
            className="size-8"
        />
    )
})

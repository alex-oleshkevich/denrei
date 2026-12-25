import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { memo } from "react"
import { type CommandContext, commandActions } from "@/commands"

const PAGE_MENU_IDS = [
    "rename-page",
    "new-subpage",
    "duplicate-page",
    "page-move-to",
    "copy-page-link",
    "page-full-width",
    "page-trash",
]

// On desktop the favorite toggle is a star in the header.
const PHONE_PAGE_MENU_IDS = ["page-favorite", ...PAGE_MENU_IDS]

export type PageMenuProps = { workspace: string; commands: NonNullable<CommandContext["page"]> }

export const PageMenu = memo(function PageMenu({ workspace, commands }: PageMenuProps) {
    const isMobile = useIsMobile()
    const getActions = () => {
        const actions = commandActions(isMobile ? PHONE_PAGE_MENU_IDS : PAGE_MENU_IDS, { workspace, page: commands })
        return actions.map((action) =>
            action.id === "page-favorite" && commands.isFavorite
                ? { ...action, label: "Remove from favorites", checked: false }
                : action,
        )
    }

    return <RowMenu getActions={getActions} label="Page actions" className="size-8" />
})

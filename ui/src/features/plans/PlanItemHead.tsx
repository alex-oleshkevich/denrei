import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { cn } from "@denrei/kit/lib/utils"
import type { ComponentProps } from "react"
import { withContextMenu } from "@/hoc/withContextMenu"
import { type PlanItemCommands, planItemMenuActions } from "./use-plan-commands"

export type GetItemCommands = (plan_item_id: string) => PlanItemCommands | undefined

export type PlanItemHeadProps = ComponentProps<"div"> & {
    plan_item_id: string
    getCommands: GetItemCommands
}

const itemActions = (plan_item_id: string, getCommands: GetItemCommands) => {
    const commands = getCommands(plan_item_id)
    return commands ? planItemMenuActions(commands) : []
}

function PlanItemHeadView({ plan_item_id, getCommands: _, className, ...props }: PlanItemHeadProps) {
    return (
        <div
            // biome-ignore lint/a11y/noNoninteractiveTabindex: the row takes the item keys, such as Alt+arrows
            tabIndex={0}
            data-list-row=""
            data-plan-item-id={plan_item_id}
            className={cn(
                "press-row group/head relative flex rounded-lg outline-none hover:bg-hover focus-visible:bg-hover focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-inset",
                className,
            )}
            {...props}
        />
    )
}

export const focusHead = (control: HTMLElement) => control.closest<HTMLElement>("[data-plan-item-id]")?.focus()

export type PlanItemMenuProps = Pick<PlanItemHeadProps, "plan_item_id" | "getCommands" | "className"> & {
    itemTitle: string
}

export function PlanItemMenu({ plan_item_id, itemTitle, getCommands, className }: PlanItemMenuProps) {
    return (
        <RowMenu
            label={`Actions for ${itemTitle}`}
            getActions={() => itemActions(plan_item_id, getCommands)}
            className={cn(
                "opacity-0 aria-expanded:opacity-100 pointer-coarse:opacity-100 group-focus-within/head:opacity-100 group-hover/head:opacity-100",
                className,
            )}
        />
    )
}

/** The focusable line of a draft epic or issue, with its right-click menu. */
export const PlanItemHead = withContextMenu(PlanItemHeadView, ({ plan_item_id, getCommands }) =>
    itemActions(plan_item_id, getCommands),
)

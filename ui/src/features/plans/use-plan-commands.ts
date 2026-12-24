import { toast } from "@denrei/kit/components/ui/toast"
import { useCallback } from "react"
import { type CommandContext, commandActions, commandIdsOf } from "@/commands"
import { apiErrorMessage } from "@/lib/api"
import type { PlanActions, PlanSummary } from "./plans-data"

export type PlanCommands = NonNullable<CommandContext["plan"]>
export type PlanItemCommands = NonNullable<CommandContext["planItem"]>

export const PLANS_PAGE = { isShown: true } as const

const PLAN_COMMAND_IDS = commandIdsOf("plan")
const ITEM_COMMAND_IDS = commandIdsOf("planItem")

export const planMenuActions = (workspace: string, plan: PlanCommands) =>
    commandActions(PLAN_COMMAND_IDS, { workspace, plan })

export const planItemMenuActions = (planItem: PlanItemCommands) => commandActions(ITEM_COMMAND_IDS, { planItem })

export const reportFailure = (error: unknown) => toast.add({ title: apiErrorMessage(error), type: "error" })

export function usePlanRemoval({ remove, restore }: PlanActions) {
    return useCallback(
        ({ plan_id, title }: Pick<PlanSummary, "plan_id" | "title">) =>
            void remove(plan_id).then(
                () =>
                    toast.add({
                        title: `Deleted “${title}”`,
                        actionProps: {
                            children: "Undo",
                            onClick: () => void restore(plan_id).catch(reportFailure),
                        },
                    }),
                reportFailure,
            ),
        [remove, restore],
    )
}

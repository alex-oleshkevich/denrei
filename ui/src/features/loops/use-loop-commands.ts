import { toast } from "@denrei/kit/components/ui/toast"
import { useNavigate } from "@tanstack/react-router"
import { useCallback, useMemo } from "react"
import { type CommandContext, commandActions, commandIdsOf, type LoopPickerKind } from "@/commands"
import { apiErrorMessage } from "@/lib/api"
import { type LoopSummary, useLoopActions } from "./loops-data"

export type LoopCommands = NonNullable<CommandContext["loop"]>

export type LoopCommandOptions = {
    canEdit: boolean
    canChangeOwner: boolean
    remove: () => void
    openPicker?: (kind: LoopPickerKind) => void
    opensRun?: boolean
}

const LOOP_COMMAND_IDS = commandIdsOf("loop")

export const LOOPS_PAGE = { isShown: true } as const

export const loopMenuActions = (workspace: string, loop: LoopCommands, loopsPage?: typeof LOOPS_PAGE) =>
    commandActions(LOOP_COMMAND_IDS, { workspace, loop, loopsPage })

export const reportFailure = (error: unknown) => toast.add({ title: apiErrorMessage(error), type: "error" })

// An editor saves on blur, and Safari and Firefox on macOS do not focus a clicked button.
export const saveFocusedField = () => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
}

export function runBlockerOf(loop: LoopSummary) {
    if (loop.is_in_flight) return "A run is in progress."
    if (!loop.agent) return "Choose who it runs as first."
    if (!loop.has_instructions) return "Add instructions first."
    return undefined
}

export function useLoopCommands(workspace: string) {
    const navigate = useNavigate()
    const actions = useLoopActions(workspace)

    const openLoop = useCallback(
        (loop_id: string) => navigate({ to: "/$workspace/loops/$loop_id", params: { workspace, loop_id } }),
        [navigate, workspace],
    )
    const openRun = useCallback(
        (session_id: string) => navigate({ to: "/$workspace/sessions/$session_id", params: { workspace, session_id } }),
        [navigate, workspace],
    )

    const commandsFor = useCallback(
        (loop: LoopSummary, options: LoopCommandOptions): LoopCommands => {
            const runBlocker = runBlockerOf(loop)
            return {
                loop_id: loop.loop_id,
                title: loop.title,
                isEnabled: loop.enabled,
                canEdit: options.canEdit,
                canChangeOwner: options.canChangeOwner,
                runBlocker,
                openPicker: options.openPicker,
                run: () => {
                    if (runBlocker) return void toast.add({ title: runBlocker, type: "error" })
                    actions.run(loop.loop_id).then(({ session_id }) => {
                        if (options.opensRun) return openRun(session_id)
                        toast.add({
                            title: `Started a run of “${loop.title}”`,
                            actionProps: { children: "Open", onClick: () => openRun(session_id) },
                        })
                    }, reportFailure)
                },
                setEnabled: (enabled) => void actions.update(loop.loop_id, { enabled }).catch(reportFailure),
                duplicate: () =>
                    void actions.duplicate(loop.loop_id).then(
                        (copy) =>
                            toast.add({
                                title: "Loop duplicated",
                                description: copy.title,
                                actionProps: { children: "Open", onClick: () => openLoop(copy.loop_id) },
                            }),
                        reportFailure,
                    ),
                remove: options.remove,
            }
        },
        [actions, openLoop, openRun],
    )

    const remove = useCallback(
        (loop: LoopSummary) =>
            void actions
                .remove(loop.loop_id)
                .then(() => toast.add({ title: `Deleted “${loop.title}”` }), reportFailure),
        [actions],
    )

    return useMemo(() => ({ commandsFor, openLoop, remove, actions }), [commandsFor, openLoop, remove, actions])
}

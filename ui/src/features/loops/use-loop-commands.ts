import { toast } from "@denrei/kit/components/ui/toast"
import { useNavigate } from "@tanstack/react-router"
import { useCallback, useMemo, useRef, useState } from "react"
import { type CommandContext, commandActions, commandIdsOf, type LoopPickerKind } from "@/commands"
import { type AgentChoice, useAgentChoices } from "@/features/sessions"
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

const NO_LOOP_IDS: ReadonlySet<string> = new Set()
const LOOP_COMMAND_IDS = commandIdsOf("loop")

export const LOOPS_PAGE = { isShown: true } as const

export const loopMenuActions = (workspace: string, loop: LoopCommands, loopsPage?: typeof LOOPS_PAGE) =>
    commandActions(LOOP_COMMAND_IDS, { workspace, loop, loopsPage })

export const STARTING = "Starting a run…"

export const reportFailure = (error: unknown) => toast.add({ title: apiErrorMessage(error), type: "error" })

// Without the agent choices (still loading), only the server can tell whether the agent can run.
export function runBlockerOf(loop: LoopSummary, isStarting: boolean, agents?: readonly AgentChoice[]) {
    if (isStarting) return STARTING
    if (loop.is_in_flight) return "A run is in progress."
    if (!loop.agent) return "Choose who it runs as first."
    if (!loop.has_instructions) return "Add instructions first."
    if (!agents) return undefined

    const agent = agents.find((candidate) => candidate.user_id === loop.agent?.user_id)
    if (!agent) return `${loop.agent.name} is no longer an agent here.`
    if (!agent.runner) return `${agent.name} has no runner.`
    if (!agent.runner.is_online) return `${agent.runner.name} is offline.`
    return undefined
}

export function useLoopCommands(workspace: string) {
    const navigate = useNavigate()
    const actions = useLoopActions(workspace)
    const { agents: agentChoices, agentsState } = useAgentChoices(workspace)
    const agents = agentsState === "ready" ? agentChoices : undefined
    const [starting, setStarting] = useState(NO_LOOP_IDS)
    const duplicating = useRef(new Set<string>())

    const openLoop = useCallback(
        (loop_id: string) => navigate({ to: "/$workspace/loops/$loop_id", params: { workspace, loop_id } }),
        [navigate, workspace],
    )
    const openRun = useCallback(
        (session_id: string) => navigate({ to: "/$workspace/sessions/$session_id", params: { workspace, session_id } }),
        [navigate, workspace],
    )

    const run = useCallback(
        (loop: LoopSummary, opensRun: boolean) => {
            const markStarting = (isStarting: boolean) =>
                setStarting((ids) => {
                    const next = new Set(ids)
                    if (isStarting) next.add(loop.loop_id)
                    else next.delete(loop.loop_id)
                    return next
                })
            markStarting(true)
            actions
                .run(loop.loop_id)
                .then(({ session_id }) => {
                    if (opensRun) return openRun(session_id)
                    toast.add({
                        title: `Started a run of “${loop.title}”`,
                        actionProps: { children: "Open", onClick: () => openRun(session_id) },
                    })
                }, reportFailure)
                .finally(() => markStarting(false))
        },
        [actions, openRun],
    )

    const duplicate = useCallback(
        (loop: LoopSummary) => {
            if (duplicating.current.has(loop.loop_id)) return
            duplicating.current.add(loop.loop_id)
            actions
                .duplicate(loop.loop_id)
                .then(
                    (copy) =>
                        toast.add({
                            title: "Loop duplicated",
                            description: copy.title,
                            actionProps: { children: "Open", onClick: () => openLoop(copy.loop_id) },
                        }),
                    reportFailure,
                )
                .finally(() => duplicating.current.delete(loop.loop_id))
        },
        [actions, openLoop],
    )

    const commandsFor = useCallback(
        (loop: LoopSummary, options: LoopCommandOptions): LoopCommands => {
            const runBlocker = runBlockerOf(loop, starting.has(loop.loop_id), agents)
            return {
                loop_id: loop.loop_id,
                title: loop.title,
                isEnabled: loop.enabled,
                canEdit: options.canEdit,
                canChangeOwner: options.canChangeOwner,
                runBlocker,
                openPicker: options.openPicker,
                run: () =>
                    runBlocker === undefined
                        ? run(loop, options.opensRun === true)
                        : toast.add({ title: runBlocker, type: "error" }),
                setEnabled: (enabled) => void actions.update(loop.loop_id, { enabled }).catch(reportFailure),
                duplicate: () => duplicate(loop),
                remove: options.remove,
            }
        },
        [actions, agents, starting, run, duplicate],
    )

    const remove = useCallback(
        (loop: LoopSummary) =>
            actions.remove(loop.loop_id).then(
                () => {
                    toast.add({ title: `Deleted “${loop.title}”` })
                    return true
                },
                (failure: unknown) => {
                    reportFailure(failure)
                    return false
                },
            ),
        [actions],
    )

    return useMemo(() => ({ commandsFor, openLoop, remove, actions }), [commandsFor, openLoop, remove, actions])
}

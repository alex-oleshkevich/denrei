import { BlockState } from "@denrei/kit/components/app/block-state"
import { EmptyState, Toolbar } from "@denrei/kit/components/app/chrome"
import { ConfirmDialog } from "@denrei/kit/components/app/confirm-dialog"
import { CollapsibleLabel, ResponsiveTabs, type TabItem } from "@denrei/kit/components/app/responsive"
import { ErrorState, NotFoundState } from "@denrei/kit/components/app/route-states"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { Button } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { Tooltip, TooltipContent, TooltipTrigger } from "@denrei/kit/components/ui/tooltip"
import { Link, useNavigate } from "@tanstack/react-router"
import { Play, Repeat2 } from "lucide-react"
import { useCallback, useEffect, useMemo, useState } from "react"
import { type LoopPickerKind, usePageCommandContext } from "@/commands"
import { createPickerStore, useWorkspacePeople } from "@/features/issues"
import { useWorkspaceProjects } from "@/features/projects"
import { GroupedRows } from "@/features/releases"
import { SessionRow, useAgentChoices, useSessions } from "@/features/sessions"
import { useWorkspaceSettings } from "@/features/settings"
import { ShellHeader } from "@/layouts/PanelLayout"
import { DocumentTitle } from "@/lib/document-title"
import { MANAGER_ROLES } from "@/lib/roles"
import { saveFocusedField } from "@/lib/save-focused-field"
import { LoopOverview } from "./LoopOverview"
import type { LoopFieldErrors } from "./LoopProperties"
import type { LoopViewer } from "./LoopsPage"
import { isRefusal, type LoopChange, type LoopView, useLoop } from "./loops-data"
import { type LoopCommands, loopMenuActions, reportFailure, useLoopCommands } from "./use-loop-commands"

type LoopTab = "overview" | "runs"

const LOOP_TAB_ITEMS: readonly TabItem<LoopTab>[] = [
    { value: "overview", label: "Overview" },
    { value: "runs", label: "Run history" },
]

export type LoopSearch = { tab?: "runs" }

export const parseLoopSearch = (search: Record<string, unknown>): LoopSearch => ({
    tab: search.tab === "runs" ? "runs" : undefined,
})

export type LoopPageProps = {
    workspace: string
    loopId: string
    viewer: LoopViewer
    search: LoopSearch
    onSearchChange: (next: LoopSearch) => void
}

export function LoopPage({ workspace, loopId, viewer, search, onSearchChange }: LoopPageProps) {
    const { loop, isLoading, notFound, error, retry } = useLoop(workspace, loopId)
    const loopsCrumb = { id: "loops", label: "Loops", render: <Link to="/$workspace/loops" params={{ workspace }} /> }

    if (loop && !notFound)
        return (
            <LoopScreen
                key={loop.loop_id}
                workspace={workspace}
                loop={loop}
                viewer={viewer}
                search={search}
                onSearchChange={onSearchChange}
            />
        )

    if (isLoading) {
        return (
            <>
                <ShellHeader crumbs={[loopsCrumb, { id: loopId, label: <Skeleton className="h-4 w-40" /> }]} />
                <div role="status" aria-label="Loading loop" className="doc-column flex flex-col gap-3 pt-8">
                    <Skeleton className="h-8 w-2/3" />
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-4 w-1/2" />
                </div>
            </>
        )
    }

    const home = <Link to="/$workspace/loops" params={{ workspace }} />
    return (
        <>
            <ShellHeader crumbs={[loopsCrumb, { id: loopId, label: notFound ? "Loop not found" : "Loop" }]} />
            {notFound ? (
                <NotFoundState line="Loop not found" home={home} homeLabel="Back to loops" homeIcon={<Repeat2 />} />
            ) : (
                <ErrorState line={error} onReload={retry} home={home} />
            )}
        </>
    )
}

type LoopScreenProps = Omit<LoopPageProps, "loopId"> & { loop: LoopView }

function LoopScreen({ workspace, loop, viewer, search, onSearchChange }: LoopScreenProps) {
    const navigate = useNavigate()
    const [isConfirmingDelete, setConfirmingDelete] = useState(false)
    const [errors, setErrors] = useState<LoopFieldErrors>({})
    const [pickers] = useState(() => createPickerStore<LoopPickerKind>())
    const { commandsFor, actions, remove } = useLoopCommands(workspace)
    const { timezone } = useWorkspaceSettings(workspace)
    const { agents, agentsState, retry: retryAgents } = useAgentChoices(workspace)
    const { projects } = useWorkspaceProjects(workspace)
    const { assignable } = useWorkspacePeople(workspace)
    const canManage = MANAGER_ROLES.includes(viewer.role)
    const canEdit = canManage || loop.owner.user_id === viewer.user_id
    const tab = search.tab ?? "overview"

    // Resolves false only when the server refused a field of this change.
    const change = useCallback(
        (next: LoopChange) => {
            setErrors((current) => Object.fromEntries(Object.entries(current).filter(([field]) => !(field in next))))
            return actions.update(loop.loop_id, next).then(
                () => true,
                (failure: unknown) => {
                    if (!isRefusal(failure)) {
                        reportFailure(failure)
                        return true
                    }
                    setErrors((current) => ({ ...current, ...failure.fields }))
                    return !Object.keys(failure.fields).some((field) => field in next)
                },
            )
        },
        [actions, loop.loop_id],
    )

    useEffect(() => {
        const resend = () => void actions.resend(loop.loop_id).catch(reportFailure)
        resend()
        window.addEventListener("online", resend)
        return () => {
            window.removeEventListener("online", resend)
            resend()
        }
    }, [actions, loop.loop_id])

    const isOverview = tab === "overview"
    // The overview opens with the saved text, so an error about refused text is over.
    useEffect(() => {
        if (isOverview) setErrors({})
    }, [isOverview])

    const commands = useMemo(
        () =>
            commandsFor(
                { ...loop, has_instructions: loop.instructions.trim() !== "" },
                {
                    canEdit,
                    canChangeOwner: canManage,
                    remove: () => setConfirmingDelete(true),
                    openPicker: isOverview ? pickers.setOpen : undefined,
                    opensRun: true,
                    // The server still has the old instructions, which a run would use.
                    runBlocker: errors.instructions,
                },
            ),
        [commandsFor, loop, canEdit, canManage, isOverview, pickers, errors.instructions],
    )
    usePageCommandContext({ loop: commands })

    const deleteLoop = () => {
        void navigate({ to: "/$workspace/loops", params: { workspace } })
        remove(loop)
    }

    return (
        <>
            <DocumentTitle parts={[loop.title, "Loops"]} />
            <ShellHeader
                crumbs={[
                    { id: "loops", label: "Loops", render: <Link to="/$workspace/loops" params={{ workspace }} /> },
                    { id: loop.loop_id, label: loop.title },
                ]}
                actions={
                    <>
                        {canEdit && <RunNowButton commands={commands} />}
                        <RowMenu
                            label="Loop actions"
                            className="size-8"
                            getActions={() => loopMenuActions(workspace, commands)}
                        />
                    </>
                }
                toolbar={
                    <Toolbar
                        left={
                            <ResponsiveTabs
                                items={LOOP_TAB_ITEMS}
                                value={tab}
                                onChange={(next) => onSearchChange(next === "runs" ? { tab: "runs" } : {})}
                                aria-label="Loop sections"
                            />
                        }
                    />
                }
            />
            {isOverview ? (
                <LoopOverview
                    loop={loop}
                    workspace={workspace}
                    timeZone={timezone}
                    canEdit={canEdit}
                    canChangeOwner={canManage}
                    agents={agents}
                    agentsState={agentsState}
                    onRetryAgents={retryAgents}
                    projects={projects}
                    people={assignable}
                    errors={errors}
                    onChange={change}
                    onEnabledChange={commands.setEnabled}
                    pickers={pickers}
                />
            ) : (
                <LoopRuns
                    workspace={workspace}
                    loopId={loop.loop_id}
                    timeZone={timezone}
                    commands={canEdit ? commands : undefined}
                />
            )}
            <ConfirmDialog
                title="Delete this loop?"
                description={`“${loop.title}” stops running. Its past runs stay in Sessions.`}
                confirmLabel="Delete"
                open={isConfirmingDelete}
                onOpenChange={setConfirmingDelete}
                onConfirm={deleteLoop}
            />
        </>
    )
}

type RunNowButtonProps = { commands: LoopCommands }

function RunNowButton({ commands }: RunNowButtonProps) {
    const button = (
        <Button
            variant="ghost"
            disabled={commands.runBlocker !== undefined}
            aria-description={commands.runBlocker}
            onClick={() => {
                saveFocusedField()
                commands.run()
            }}
        >
            <Play />
            <CollapsibleLabel>Run now</CollapsibleLabel>
        </Button>
    )
    if (commands.runBlocker === undefined) return button

    return (
        <Tooltip>
            <TooltipTrigger render={<span className="inline-flex" />}>{button}</TooltipTrigger>
            <TooltipContent>{commands.runBlocker}</TooltipContent>
        </Tooltip>
    )
}

type LoopRunsProps = { workspace: string; loopId: string; timeZone?: string; commands?: LoopCommands }

function LoopRuns({ workspace, loopId, timeZone, commands }: LoopRunsProps) {
    const { sessions, isLoading, error, retry } = useSessions(workspace, { loopId })
    const items = useMemo(
        () => sessions.map((session) => ({ type: "row" as const, key: session.session_id, row: session })),
        [sessions],
    )

    return (
        <BlockState
            isLoading={isLoading}
            loadingLabel="Loading runs"
            error={error}
            errorTitle="Could not load runs"
            onRetry={retry}
            empty={
                sessions.length === 0 && (
                    <EmptyState
                        icon={<Repeat2 />}
                        title="No runs yet"
                        description={commands?.runBlocker ?? "Each run opens a session with the loop's instructions."}
                        action={
                            commands && (
                                <Button disabled={commands.runBlocker !== undefined} onClick={commands.run}>
                                    Run now
                                </Button>
                            )
                        }
                    />
                )
            }
        >
            <GroupedRows
                label="Runs"
                items={items}
                renderRow={(session, props) => (
                    <SessionRow
                        session={session}
                        workspace={workspace}
                        startTimeZone={timeZone}
                        style={props.style}
                        data-index={props["data-index"]}
                    />
                )}
            />
        </BlockState>
    )
}

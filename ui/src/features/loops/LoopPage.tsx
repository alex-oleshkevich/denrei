import { EmptyState, Toolbar } from "@denrei/kit/components/app/chrome"
import { CollapsibleLabel, ResponsiveTabs, type TabItem } from "@denrei/kit/components/app/responsive"
import { ErrorState, NotFoundState } from "@denrei/kit/components/app/route-states"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { Button } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { Tooltip, TooltipContent, TooltipTrigger } from "@denrei/kit/components/ui/tooltip"
import { Link, useNavigate } from "@tanstack/react-router"
import { LoaderCircle, Play, Repeat2 } from "lucide-react"
import { useState } from "react"
import { type LoopPickerKind, usePageCommandContext } from "@/commands"
import { createPickerStore, usePickerOpen, useWorkspacePeople } from "@/features/issues"
import { useWorkspaceProjects } from "@/features/projects"
import { SessionList, useAgentChoices, useSessions } from "@/features/sessions"
import { useWorkspaceSettings } from "@/features/settings"
import { ShellHeader } from "@/layouts/PanelLayout"
import { ApiError, apiErrorMessage } from "@/lib/api"
import { DocumentTitle } from "@/lib/document-title"
import { MANAGER_ROLES } from "@/lib/roles"
import { DeleteLoopDialog } from "./DeleteLoopDialog"
import { LoopOverview } from "./LoopOverview"
import type { LoopFieldErrors } from "./LoopProperties"
import type { LoopViewer } from "./LoopsPage"
import { type LoopChange, type LoopView, useLoop, useRecurrencePreview } from "./loops-data"
import { type LoopCommands, loopMenuActions, reportFailure, STARTING, useLoopCommands } from "./use-loop-commands"

const UNPROCESSABLE = 422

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
    const { open, openChange } = usePickerOpen(pickers)
    const { commandsFor, actions, remove } = useLoopCommands(workspace)
    const { timezone } = useWorkspaceSettings(workspace)
    const { agents, agentsState, retry: retryAgents } = useAgentChoices(workspace)
    const { projects } = useWorkspaceProjects(workspace)
    const { assignable } = useWorkspacePeople(workspace)
    const { upcomingRuns, previewError, preview } = useRecurrencePreview(workspace, timezone, loop.upcoming_runs)
    const canManage = MANAGER_ROLES.includes(viewer.role)
    const canEdit = canManage || loop.owner.user_id === viewer.user_id
    const tab = search.tab ?? "overview"

    const change = (next: LoopChange) => {
        setErrors({})
        actions.update(loop.loop_id, next).catch((failure: unknown) => {
            if (!(failure instanceof ApiError && failure.status === UNPROCESSABLE)) return reportFailure(failure)
            setErrors(next.enabled === undefined ? failure.fields : { enabled: apiErrorMessage(failure) })
        })
    }

    const commands = commandsFor(loop, {
        canEdit,
        canChangeOwner: canManage,
        remove: () => setConfirmingDelete(true),
        openPicker: tab === "overview" ? pickers.setOpen : undefined,
        opensRun: true,
    })
    usePageCommandContext({ loop: commands })

    const deleteLoop = () =>
        void remove(loop).then((isDeleted) => {
            if (isDeleted) void navigate({ to: "/$workspace/loops", params: { workspace } })
        })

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
            {tab === "overview" ? (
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
                    upcomingRuns={upcomingRuns}
                    previewError={previewError}
                    onPreview={preview}
                    onChange={change}
                    open={open}
                    onOpenChange={openChange}
                />
            ) : (
                <LoopRuns
                    workspace={workspace}
                    loopId={loop.loop_id}
                    timeZone={timezone}
                    commands={canEdit ? commands : undefined}
                />
            )}
            <DeleteLoopDialog
                title={loop.title}
                open={isConfirmingDelete}
                onOpenChange={setConfirmingDelete}
                onConfirm={deleteLoop}
            />
        </>
    )
}

type RunNowButtonProps = { commands: LoopCommands }

function RunNowButton({ commands }: RunNowButtonProps) {
    const isStarting = commands.runBlocker === STARTING
    const button = (
        <Button
            variant="ghost"
            disabled={commands.runBlocker !== undefined}
            aria-description={commands.runBlocker}
            onClick={commands.run}
        >
            {isStarting ? <LoaderCircle className="motion-safe:animate-spin" /> : <Play />}
            <CollapsibleLabel>{isStarting ? "Starting…" : "Run now"}</CollapsibleLabel>
        </Button>
    )
    if (commands.runBlocker === undefined || isStarting) return button

    return (
        <Tooltip>
            <TooltipTrigger render={<span className="inline-flex" />}>{button}</TooltipTrigger>
            <TooltipContent>{commands.runBlocker}</TooltipContent>
        </Tooltip>
    )
}

type LoopRunsProps = { workspace: string; loopId: string; timeZone: string; commands?: LoopCommands }

function LoopRuns({ workspace, loopId, timeZone, commands }: LoopRunsProps) {
    const { sessions, isLoading, error, retry } = useSessions(workspace, { loopId })

    return (
        <SessionList
            sessions={sessions}
            isLoading={isLoading}
            error={error}
            onRetry={retry}
            workspace={workspace}
            startTimeZone={timeZone}
            empty={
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
            }
        />
    )
}

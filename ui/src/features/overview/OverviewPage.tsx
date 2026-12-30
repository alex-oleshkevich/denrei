import { BlockState } from "@denrei/kit/components/app/block-state"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { Button, buttonVariants } from "@denrei/kit/components/ui/button"
import { localToday } from "@denrei/kit/lib/dates"
import { defaultRecurrence, todayIn, toRRule } from "@denrei/kit/lib/recurrence"
import { Link } from "@tanstack/react-router"
import { type ReactElement, type ReactNode, useMemo, useState } from "react"
import { commandActions, commandIdsOf, usePageCommandContext } from "@/commands"
import { type LoopView, type LoopViewer, reportFailure } from "@/features/loops"
import { useWorkspaceProjects } from "@/features/projects"
import { useAgentChoices } from "@/features/sessions"
import { useWorkspaceSettings } from "@/features/settings"
import { ago } from "@/lib/dates"
import { MANAGER_ROLES } from "@/lib/roles"
import { OverviewWriterDialog } from "./OverviewWriterDialog"
import { GoalList, ItemList, ProjectList, PullRequestList, ReleaseList, WaitingList } from "./overview-blocks"
import {
    type OverviewBlock,
    type OverviewView,
    type OverviewWriter,
    useOverview,
    useOverviewActions,
} from "./overview-data"

const WRITE_HOUR = 8
const OVERVIEW_COMMAND_IDS = commandIdsOf("overview")

const WEEKDAYS_AT_EIGHT = toRRule({
    ...defaultRecurrence,
    unit: "week",
    weekdays: ["MO", "TU", "WE", "TH", "FR"],
    hour: WRITE_HOUR,
})

const defaultInstructions = (place: string, isWorkspace: boolean) =>
    isWorkspace
        ? "Write the Denrei Overview of all projects, then the page of each project that has no agent of its own."
        : `Write the Denrei Overview of ${place}.`

const linkClass =
    "rounded-sm font-medium text-fg-secondary underline underline-offset-3 outline-none hover:text-fg-primary focus-visible:ring-2 focus-visible:ring-focus"

const isWrittenSince = ({ written_at }: OverviewView, time: string) =>
    written_at !== null && Date.parse(written_at) >= Date.parse(time)

const pick = <Item,>(items: Item[], idOf: (item: Item) => string, ids: string[]) =>
    ids.flatMap((id) => items.find((item) => idOf(item) === id) ?? [])

export type OverviewPageProps = {
    workspace: string
    project_key?: string
    viewer: LoopViewer
    renderHeader: (actions?: ReactNode) => ReactNode
}

export function OverviewPage({ workspace, project_key, viewer, renderHeader }: OverviewPageProps) {
    const { overview, isLoading, error, retry } = useOverview(workspace, project_key)

    return (
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-7 p-4 @md/panel:p-8">
            {overview ? (
                <OverviewContent
                    workspace={workspace}
                    project_key={project_key}
                    viewer={viewer}
                    renderHeader={renderHeader}
                    overview={overview}
                />
            ) : (
                <>
                    {renderHeader()}
                    <BlockState
                        isLoading={isLoading}
                        loadingLabel="Loading the overview"
                        error={error}
                        errorTitle="Could not load the overview"
                        onRetry={retry}
                    />
                </>
            )}
        </div>
    )
}

type OverviewContentProps = OverviewPageProps & { overview: OverviewView }

function OverviewContent({ workspace, project_key, viewer, renderHeader, overview }: OverviewContentProps) {
    const { loop, is_workspace_writer } = overview
    const ownLoop = is_workspace_writer ? null : loop
    const agent = loop?.agent
    const lastRun = loop?.last_run
    const [isChoosing, setIsChoosing] = useState(false)
    const [isStarting, setIsStarting] = useState(false)
    const actions = useOverviewActions(workspace, project_key)
    const { projects } = useWorkspaceProjects(workspace)
    const canEdit = !ownLoop || MANAGER_ROLES.includes(viewer.role) || ownLoop.owner.user_id === viewer.user_id
    const canWrite = canEdit && Boolean(ownLoop?.agent) && !ownLoop?.is_in_flight && !isStarting
    const projectNames = project_key ? undefined : Object.fromEntries(projects.map(({ key, name }) => [key, name]))

    const startWriting = (loop_id: string) => {
        setIsStarting(true)
        actions
            .write(loop_id)
            .catch(reportFailure)
            .finally(() => setIsStarting(false))
    }
    const write = () => ownLoop && startWriting(ownLoop.loop_id)
    const chooseWriter = () => setIsChoosing(true)
    const overviewCommands = { canEdit, canWrite, write, chooseWriter }
    usePageCommandContext({ overview: overviewCommands })

    const save = async (writer: OverviewWriter) => {
        const saved = await actions.save(writer)
        if (!ownLoop?.agent && saved.loop) startWriting(saved.loop.loop_id)
    }

    const sessionLink = (session_id: string, label: string) => (
        <Link to="/$workspace/sessions/$session_id" params={{ workspace, session_id }} className={linkClass}>
            {label}
        </Link>
    )

    const linkTo = (target?: string): ReactElement | undefined => {
        const colon = target?.indexOf(":") ?? -1
        const kind = target?.slice(0, colon)
        const id = target?.slice(colon + 1) ?? ""
        const epic = kind === "epic" && overview.epics.find(({ epic_id }) => epic_id === id)
        const release = kind === "release" && overview.releases.find(({ release_id }) => release_id === id)
        const pullRequest =
            kind === "pull_request" && overview.pull_requests.find(({ pull_request_id }) => pull_request_id === id)

        if (kind === "issue") return <Link to="/$workspace/issue/$key" params={{ workspace, key: id }} />
        if (epic)
            return (
                <Link
                    to="/$workspace/projects/$key/epics/$epic_id"
                    params={{ workspace, key: epic.project_key, epic_id: id }}
                />
            )
        if (release)
            return (
                <Link
                    to="/$workspace/projects/$key/releases/$release_id"
                    params={{ workspace, key: release.project_key, release_id: id }}
                />
            )
        // biome-ignore lint/a11y/useAnchorContent: the row renders the text inside the link
        if (pullRequest) return <a href={pullRequest.url} target="_blank" rel="noreferrer" />
        return undefined
    }

    const renderBlock = (block: OverviewBlock, index: number): ReactNode => {
        switch (block.type) {
            case "list":
                return (
                    <ItemList
                        key={index}
                        heading={block.heading}
                        items={block.items.map(({ text, link }) => ({ text, link: linkTo(link) }))}
                    />
                )
            case "goals": {
                const epics = pick(overview.epics, ({ epic_id }) => epic_id, block.epic_ids)
                return (
                    epics.length > 0 && (
                        <GoalList
                            key={index}
                            workspace={workspace}
                            heading={block.heading}
                            epics={epics}
                            projectNames={projectNames}
                        />
                    )
                )
            }
            case "pull_requests": {
                const pullRequests = pick(overview.pull_requests, (row) => row.pull_request_id, block.pull_request_ids)
                return (
                    pullRequests.length > 0 && (
                        <PullRequestList
                            key={index}
                            heading={block.heading}
                            pullRequests={pullRequests}
                            projectNames={projectNames}
                        />
                    )
                )
            }
            case "releases": {
                const releases = pick(overview.releases, ({ release_id }) => release_id, block.release_ids)
                return (
                    releases.length > 0 && (
                        <ReleaseList
                            key={index}
                            workspace={workspace}
                            heading={block.heading}
                            releases={releases}
                            projectNames={projectNames}
                        />
                    )
                )
            }
        }
    }

    const writingSessionId = loop?.is_in_flight ? lastRun?.session_id : undefined
    const status = writingSessionId
        ? sessionLink(writingSessionId, "Writing…")
        : overview.written_at && `Updated ${ago(overview.written_at)}`
    const notice =
        !agent && overview.written_at ? (
            <>
                No agent writes this page.{" "}
                {canEdit && (
                    <button type="button" className={linkClass} onClick={chooseWriter}>
                        Choose an agent
                    </button>
                )}
            </>
        ) : loop && !loop.enabled ? (
            <>
                Updates are paused.{" "}
                <Link
                    to="/$workspace/loops/$loop_id"
                    params={{ workspace, loop_id: loop.loop_id }}
                    className={linkClass}
                >
                    Open the loop
                </Link>
            </>
        ) : agent && overview.is_agent_offline ? (
            `The computer that runs ${agent.name} is offline.`
        ) : lastRun?.status === "error" && !loop?.is_in_flight && !isWrittenSince(overview, lastRun.started_at) ? (
            <>The last page could not be written. {sessionLink(lastRun.session_id, "Open the session")}</>
        ) : null
    const isWritten = Boolean(agent || overview.written_at)
    const main = overview.blocks.filter((block) => !block.aside)
    const aside = overview.blocks.filter((block) => block.aside)

    return (
        <>
            {renderHeader(
                <>
                    {status && <span className="whitespace-nowrap px-1 text-fg-tertiary text-meta">{status}</span>}
                    {canEdit && (
                        <RowMenu
                            label="Overview actions"
                            className="size-8"
                            getActions={() => commandActions(OVERVIEW_COMMAND_IDS, { overview: overviewCommands })}
                        />
                    )}
                </>,
            )}
            {isWritten ? (
                <section className="flex max-w-[62ch] flex-col gap-1" aria-live="polite">
                    {overview.title ? (
                        <h2 className="wrap-anywhere text-balance font-semibold text-fg-primary text-title">
                            {overview.title}
                        </h2>
                    ) : (
                        <h2 className="text-body text-fg-tertiary">
                            {agent && loop?.is_in_flight
                                ? `${agent.name} is writing this page.`
                                : agent && loop?.enabled
                                  ? `${agent.name} writes this page on its next run.`
                                  : "No page yet."}
                        </h2>
                    )}
                    {notice && <p className="text-fg-tertiary text-meta">{notice}</p>}
                </section>
            ) : (
                <NoWriter
                    workspace={workspace}
                    isProject={Boolean(project_key) && !ownLoop}
                    canEdit={canEdit}
                    onChoose={chooseWriter}
                />
            )}
            <div className="grid gap-7 @3xl/panel:grid-cols-[minmax(0,1fr)_14rem] @3xl/panel:gap-10">
                <div className="flex min-w-0 flex-col gap-7">
                    {overview.waiting.length > 0 && (
                        <WaitingList workspace={workspace} waiting={overview.waiting} projectNames={projectNames} />
                    )}
                    {overview.projects.length > 0 && <ProjectList workspace={workspace} projects={overview.projects} />}
                    {main.map(renderBlock)}
                </div>
                {aside.length > 0 && <div className="flex min-w-0 flex-col gap-7">{aside.map(renderBlock)}</div>}
            </div>
            {isChoosing && (
                <WriterDialog
                    workspace={workspace}
                    project_key={project_key}
                    loop={ownLoop}
                    onSave={save}
                    onOpenChange={setIsChoosing}
                />
            )}
        </>
    )
}

type NoWriterProps = { workspace: string; isProject: boolean; canEdit: boolean; onChoose: () => void }

function NoWriter({ workspace, isProject, canEdit, onChoose }: NoWriterProps) {
    return (
        <section className="flex flex-col items-start gap-3">
            <h2 className="text-balance font-semibold text-fg-primary text-title">
                {canEdit ? "Choose who writes this page" : "No page yet"}
            </h2>
            {canEdit && (
                <div className="flex flex-wrap gap-2">
                    {isProject && (
                        <Link to="/$workspace/" params={{ workspace }} className={buttonVariants()}>
                            Choose for all projects
                        </Link>
                    )}
                    <Button variant={isProject ? "outline" : "default"} onClick={onChoose}>
                        {isProject ? "Choose for this project" : "Choose an agent"}
                    </Button>
                </div>
            )}
        </section>
    )
}

type WriterDialogProps = {
    workspace: string
    project_key?: string
    loop: LoopView | null
    onSave: (writer: OverviewWriter) => Promise<void>
    onOpenChange: (open: boolean) => void
}

function WriterDialog({ workspace, project_key, loop, onSave, onOpenChange }: WriterDialogProps) {
    const { agents, agentsState, retry } = useAgentChoices(workspace)
    const { timezone } = useWorkspaceSettings(workspace)
    const { projects } = useWorkspaceProjects(workspace)
    const firstOnlineAgentId = agents.find((agent) => agent.runner?.is_online)?.user_id ?? ""
    const projectName = projects.find(({ key }) => key === project_key)?.name
    const place = project_key ? `${projectName ?? project_key} (${project_key})` : "all projects"

    const defaults = useMemo<OverviewWriter>(
        () => ({
            agent_id: loop?.agent?.user_id ?? firstOnlineAgentId,
            recurrence: loop?.recurrence ?? WEEKDAYS_AT_EIGHT,
            starts_on: loop?.starts_on ?? (timezone ? todayIn(timezone) : localToday()),
            instructions: loop?.instructions ?? defaultInstructions(place, !project_key),
        }),
        [loop, firstOnlineAgentId, timezone, place, project_key],
    )

    return (
        <OverviewWriterDialog
            workspace={workspace}
            timeZone={timezone}
            defaults={defaults}
            isFirst={!loop?.agent}
            agents={agents}
            agentsState={agentsState}
            onRetryAgents={retry}
            onSave={onSave}
            onOpenChange={onOpenChange}
        />
    )
}

import { BlockState } from "@denrei/kit/components/app/block-state"
import { localToday } from "@denrei/kit/lib/dates"
import { defaultRecurrence, describeRecurrence, fromRRule, todayIn, toRRule } from "@denrei/kit/lib/recurrence"
import { Link } from "@tanstack/react-router"
import { type ReactNode, useMemo, useState } from "react"
import { usePageCommandContext } from "@/commands"
import { type LoopView, type LoopViewer, reportFailure } from "@/features/loops"
import { useWorkspaceProjects } from "@/features/projects"
import { useAgentChoices } from "@/features/sessions"
import { useWorkspaceSettings } from "@/features/settings"
import { MANAGER_ROLES } from "@/lib/roles"
import { OverviewWriterDialog } from "./OverviewWriterDialog"
import {
    BlockText,
    Briefing,
    GoalList,
    linkClass,
    NewsList,
    NoWriter,
    type RenderLink,
    WaitingList,
    WriterLine,
} from "./overview-blocks"
import {
    type OverviewBlock,
    type OverviewView,
    type OverviewWriter,
    type TextBlock,
    useOverview,
    useOverviewActions,
} from "./overview-data"
import { PullRequestList, ReleaseList } from "./work-blocks"

const WRITE_HOUR = 8

const WEEKDAYS_AT_EIGHT = toRRule({
    ...defaultRecurrence,
    unit: "week",
    weekdays: ["MO", "TU", "WE", "TH", "FR"],
    hour: WRITE_HOUR,
})

const defaultInstructions = (place: string, isWorkspace: boolean) =>
    `Write the Denrei Overview of ${place}, for a busy owner, in plain words with no technical detail. ` +
    "Open with where things stand now: what is live, what is being worked on, what comes next. Then say what changed. " +
    (isWorkspace
        ? "Do this across all projects, then write the page of each project that has no agent of its own. "
        : "") +
    "Say each thing once: the opening text gives the meaning, and the news adds only what the text leaves out. " +
    "Finished work is not live until its release is out, so do not write that customers have it. " +
    "Keep it short: a title of one short sentence, one to three short texts, then the news, goals, pull requests " +
    "and releases that matter today. On a quiet day write little."

const pick = <Item,>(items: Item[], idOf: (item: Item) => string, ids: string[]) =>
    ids.flatMap((id) => items.find((item) => idOf(item) === id) ?? [])

export type OverviewPageProps = { workspace: string; project_key?: string; viewer: LoopViewer }

export function OverviewPage({ workspace, project_key, viewer }: OverviewPageProps) {
    const { overview, isLoading, error, retry } = useOverview(workspace, project_key)

    return (
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-7 p-4 @md/panel:p-8">
            {overview ? (
                <OverviewContent workspace={workspace} project_key={project_key} viewer={viewer} overview={overview} />
            ) : (
                <BlockState
                    isLoading={isLoading}
                    loadingLabel="Loading the overview"
                    error={error}
                    errorTitle="Could not load the overview"
                    onRetry={retry}
                />
            )}
        </div>
    )
}

type OverviewContentProps = OverviewPageProps & { overview: OverviewView }

function OverviewContent({ workspace, project_key, viewer, overview }: OverviewContentProps) {
    const { loop, is_workspace_writer } = overview
    const ownLoop = is_workspace_writer ? null : loop
    const agent = loop?.agent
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
    usePageCommandContext({ overview: { canEdit, canWrite, write, chooseWriter } })

    const save = async (writer: OverviewWriter) => {
        const saved = await actions.save(writer)
        if (!ownLoop?.agent && saved.loop) startWriting(saved.loop.loop_id)
    }

    const renderLink: RenderLink = (label, target) => {
        const colon = target.indexOf(":")
        const kind = target.slice(0, colon)
        const id = target.slice(colon + 1)
        const epic = kind === "epic" && overview.epics.find(({ epic_id }) => epic_id === id)
        const release = kind === "release" && overview.releases.find(({ release_id }) => release_id === id)
        const pullRequest =
            kind === "pull_request" && overview.pull_requests.find(({ pull_request_id }) => pull_request_id === id)

        if (kind === "issue")
            return (
                <Link to="/$workspace/issue/$key" params={{ workspace, key: id }} className={linkClass}>
                    {label}
                </Link>
            )
        if (epic)
            return (
                <Link
                    to="/$workspace/projects/$key/epics/$epic_id"
                    params={{ workspace, key: epic.project_key, epic_id: id }}
                    className={linkClass}
                >
                    {label}
                </Link>
            )
        if (release)
            return (
                <Link
                    to="/$workspace/projects/$key/releases/$release_id"
                    params={{ workspace, key: release.project_key, release_id: id }}
                    className={linkClass}
                >
                    {label}
                </Link>
            )
        if (pullRequest)
            return (
                <a href={pullRequest.url} target="_blank" rel="noreferrer" className={linkClass}>
                    {label}
                </a>
            )
        return label
    }

    const waitingEpicIds = new Set(
        overview.waiting.flatMap((item) => (item.kind === "review" ? (item.epic_id ?? []) : [])),
    )

    const renderBlock = (block: OverviewBlock, index: number): ReactNode => {
        switch (block.type) {
            case "text":
                return <BlockText key={index} block={block} renderLink={renderLink} />
            case "news":
                return <NewsList key={index} heading={block.heading} items={block.items} renderLink={renderLink} />
            case "goals": {
                const epics = pick(overview.epics, ({ epic_id }) => epic_id, block.epic_ids)
                return (
                    epics.length > 0 && (
                        <GoalList
                            key={index}
                            workspace={workspace}
                            heading={block.heading}
                            epics={epics}
                            waitingEpicIds={waitingEpicIds}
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

    const firstOther = overview.blocks.findIndex((block) => block.type !== "text" || block.aside)
    const opening = overview.blocks.slice(0, firstOther === -1 ? undefined : firstOther) as TextBlock[]
    const rest = overview.blocks.slice(opening.length)
    const aside = rest.filter((block) => block.aside)
    const lastRun = loop?.last_run

    return (
        <>
            {(loop && agent) || overview.written_at ? (
                <Briefing
                    title={overview.title}
                    placeholder={
                        is_workspace_writer && agent && loop.enabled && !loop.is_in_flight
                            ? `${agent.name} writes this page on its next run.`
                            : undefined
                    }
                    texts={opening}
                    renderLink={renderLink}
                >
                    <WriterLine
                        workspace={workspace}
                        authorName={overview.author?.name}
                        writtenAt={overview.written_at}
                        agent={
                            loop && agent
                                ? {
                                      name: agent.name,
                                      schedule: loop.enabled
                                          ? describeRecurrence(fromRRule(loop.recurrence))
                                          : "Paused",
                                  }
                                : undefined
                        }
                        canEdit={canEdit}
                        isWorkspaceWriter={is_workspace_writer && Boolean(agent)}
                        isStarting={isStarting}
                        writingSessionId={loop?.is_in_flight ? lastRun?.session_id : undefined}
                        problem={
                            agent && lastRun?.is_runner_offline
                                ? {
                                      text: `The computer that runs ${agent.name} is offline.`,
                                      session_id: lastRun.session_id,
                                  }
                                : agent && lastRun?.status === "error" && !loop?.is_in_flight
                                  ? { text: "The last page could not be written.", session_id: lastRun.session_id }
                                  : undefined
                        }
                        onWrite={write}
                        onChoose={chooseWriter}
                    />
                </Briefing>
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
                    <WaitingList workspace={workspace} waiting={overview.waiting} projectNames={projectNames} />
                    {rest.filter((block) => !block.aside).map(renderBlock)}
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
            isWorkspace={!project_key}
            agents={agents}
            agentsState={agentsState}
            onRetryAgents={retry}
            onSave={onSave}
            onOpenChange={onOpenChange}
        />
    )
}

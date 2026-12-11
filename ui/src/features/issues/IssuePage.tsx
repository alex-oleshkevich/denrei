import { EmptyState } from "@denrei/kit/components/app/chrome"
import { Person } from "@denrei/kit/components/app/people"
import type { PersonOption } from "@denrei/kit/components/app/pickers"
import { SplitView, type SplitViewProps } from "@denrei/kit/components/app/responsive"
import { ErrorState, NotFoundState } from "@denrei/kit/components/app/route-states"
import { Button } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { toast } from "@denrei/kit/components/ui/toast"
import { Link, useNavigate } from "@tanstack/react-router"
import { Trash2 } from "lucide-react"
import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { type CommandContext, commandActions, commands, openOverlay, usePageCommandContext } from "@/commands"
import { type ProjectData, useWorkspaceProjects } from "@/features/projects"
import { ShellHeader } from "@/layouts/PanelLayout"
import { ApiError } from "@/lib/api"
import { MANAGER_ROLES } from "@/lib/roles"
import { useFileTransfer } from "@/lib/uploads"
import { useProjectEpics } from "./epics-data"
import { IssueActivity, type IssueActivityProps } from "./IssueActivity"
import { IssueHeader } from "./IssueHeader"
import { IssueMain } from "./IssueMain"
import { IssueProperties, type IssuePropertiesProps } from "./IssueProperties"
import { IssueReferences, useFilePicker } from "./IssueReferences"
import { IssueRelationsAside, IssueRelationsSection } from "./IssueRelationsConnected"
import { IssueSubIssues } from "./IssueSubIssues"
import { useIssueFeed } from "./issue-feed-data"
import { issueKey as formatIssueKey } from "./issue-format"
import { PriorityIcon, StatusIcon } from "./issue-icons"
import { useWorkspacePeople } from "./issue-people"
import { useReferenceChips, useReferenceSources } from "./issue-references"
import {
    type IssueChange,
    type IssueData,
    listOrder,
    type StatusData,
    useCreateIssue,
    useProjectIssues,
} from "./issues-data"
import { useWorkspaceLabels } from "./labels-data"
import { MentionedIn } from "./MentionedIn"
import { useIssueReferences } from "./references-data"
import { createPickerStore, type PickerStore, usePickerOpen } from "./use-issue-properties"

const ISSUE_COMMAND_IDS = commands.filter((command) => command.scope === "issue").map((command) => command.id)

export type IssuePageViewer = { user_id: string; role: string }

export type IssuePageProps = { workspace: string; issueKey: string; viewer: IssuePageViewer }

function parseKey(key: string): { projectKey: string; number: number } | undefined {
    const dash = key.lastIndexOf("-")
    const number = Number(key.slice(dash + 1))
    if (dash < 1 || !Number.isInteger(number) || number < 1) return undefined
    return { projectKey: key.slice(0, dash).toUpperCase(), number }
}

export function IssuePage({ workspace, issueKey, viewer }: IssuePageProps) {
    const { projects, isLoading } = useWorkspaceProjects(workspace)
    const parsed = parseKey(issueKey)
    const project = parsed && projects.find((candidate) => candidate.key === parsed.projectKey)

    if (parsed && project)
        return (
            <ProjectIssuePage
                key={`${workspace}:${project.project_id}:${parsed.number}`}
                workspace={workspace}
                project={project}
                number={parsed.number}
                viewer={viewer}
            />
        )
    if (parsed && isLoading) return <IssueLoading />
    return <IssueNotFound workspace={workspace} />
}

function IssueLoading() {
    return (
        <>
            <ShellHeader crumbs={[{ label: <Skeleton className="h-4 w-40" /> }]} />
            <div role="status" aria-label="Loading issue" className="flex flex-col gap-3 px-10 pt-8">
                <Skeleton className="h-8 w-2/3" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-1/2" />
            </div>
        </>
    )
}

function IssueNotFound({ workspace }: { workspace: string }) {
    return (
        <>
            <ShellHeader crumbs={[{ label: "Issue not found" }]} />
            <NotFoundState line="Issue not found" home={<Link to="/$workspace/inbox" params={{ workspace }} />} />
        </>
    )
}

type ProjectIssuePageProps = { workspace: string; project: ProjectData; number: number; viewer: IssuePageViewer }

function ProjectIssuePage({ workspace, project, number, viewer }: ProjectIssuePageProps) {
    const navigate = useNavigate()
    const { issues, allIssues, statuses, isLoading, updateIssue, deleteIssue, restoreIssue, loadIssueByKey } =
        useProjectIssues(workspace, project.project_id)
    const { epics } = useProjectEpics(workspace, project.project_id)
    const { people, assignable, agents } = useWorkspacePeople(workspace)
    const labels = useWorkspaceLabels(workspace)
    const { upload, resolveFile } = useFileTransfer(workspace)
    const issue = allIssues.find((candidate) => candidate.number === number)
    const { renderLinkedReference } = useReferenceChips(workspace, project, issues, statuses, people)
    const references = useReferenceSources(workspace, project, issue?.issue_id, issues, statuses, assignable)
    const ordered = useMemo(() => listOrder(issues, statuses), [issues, statuses])
    const subIssues = useMemo(
        () => ordered.filter((candidate) => candidate.parent_id === issue?.issue_id),
        [ordered, issue?.issue_id],
    )
    const parent = issues.find((candidate) => candidate.issue_id === issue?.parent_id)
    const createIssue = useCreateIssue(workspace, project.project_id)
    const position = ordered.findIndex((candidate) => candidate.number === number)
    const key = formatIssueKey(project, { number })
    const [pickers] = useState(createPickerStore)
    const [loadError, setLoadError] = useState<unknown>()
    const [error, setError] = useState<string>()

    useEffect(() => {
        if (isLoading || issue) return
        loadIssueByKey(key).catch(setLoadError)
    }, [isLoading, issue, key, loadIssueByKey])

    const issueId = issue?.issue_id
    const issueCommandsRef = useRef<CommandContext["issue"]>(undefined)
    const getActions = useCallback(
        () => commandActions(ISSUE_COMMAND_IDS, { navigate, workspace, issue: issueCommandsRef.current }),
        [navigate, workspace],
    )
    const onChange = useCallback(
        (change: IssueChange) => {
            if (!issueId) return
            return updateIssue(issueId, change).then(
                () => {
                    setError(undefined)
                    return true
                },
                (failure) => {
                    const message = failure instanceof Error ? failure.message : "Could not save the change"
                    if (change.label_ids) toast.add({ title: message, type: "error" })
                    else setError(message)
                    return false
                },
            )
        },
        [issueId, updateIssue],
    )

    const changeSubIssue = useCallback(
        (subIssueId: string, change: IssueChange) =>
            updateIssue(subIssueId, change).catch((failure) =>
                toast.add({
                    title: failure instanceof Error ? failure.message : "Could not save the change",
                    type: "error",
                }),
            ),
        [updateIssue],
    )
    const createSubIssue = useCallback(
        (title: string) =>
            createIssue({ title, type: "task", parent_id: issueId }).catch((failure) =>
                toast.add({
                    title: failure instanceof Error ? failure.message : "Could not create the sub-issue",
                    type: "error",
                }),
            ),
        [createIssue, issueId],
    )

    const attachments = useIssueReferences(workspace, project.project_id, issueId)
    const { picker, openPicker } = useFilePicker(attachments.addFiles)

    const subIssuesSection = useMemo(
        () => (
            <IssueSubIssues
                workspace={workspace}
                projectKey={project.key}
                subIssues={subIssues}
                statuses={statuses}
                people={people}
                assignable={assignable}
                onChange={changeSubIssue}
                onCreate={createSubIssue}
            />
        ),
        [workspace, project.key, subIssues, statuses, people, assignable, changeSubIssue, createSubIssue],
    )

    const feedSection = useMemo(
        () =>
            issueId && (
                <IssueFeed
                    viewer={viewer}
                    workspace={workspace}
                    projectId={project.project_id}
                    issueId={issueId}
                    people={people}
                    statuses={statuses}
                    labels={labels}
                    references={references}
                    renderReference={renderLinkedReference}
                />
            ),
        [viewer, workspace, project.project_id, issueId, people, statuses, labels, references, renderLinkedReference],
    )

    const restore = useCallback(
        () =>
            restoreIssue(issueId ?? "").catch((failure) =>
                toast.add({
                    title: failure instanceof Error ? failure.message : "Could not restore the issue",
                    type: "error",
                }),
            ),
        [issueId, restoreIssue],
    )
    const onDelete = useCallback(() => {
        deleteIssue(issueId ?? "").then(
            () =>
                toast.add({
                    title: `${key} deleted`,
                    actionProps: { children: "Undo", onClick: restore },
                }),
            (failure) =>
                toast.add({
                    title: failure instanceof Error ? failure.message : "Could not delete the issue",
                    type: "error",
                }),
        )
    }, [issueId, deleteIssue, restore, key])

    if (!issue) {
        if (loadError === undefined) return <IssueLoading />
        if (loadError instanceof ApiError && loadError.status === 404) return <IssueNotFound workspace={workspace} />
        return (
            <ErrorState
                message={loadError instanceof Error ? loadError.message : undefined}
                onReload={() => location.reload()}
                home={<Link to="/$workspace/inbox" params={{ workspace }} />}
            />
        )
    }

    const neighborKey = (offset: number) => {
        const neighbor = position >= 0 ? ordered[position + offset] : undefined
        return neighbor && formatIssueKey(project, neighbor)
    }
    const isDeleted = Boolean(issue.deleted_at)
    const previousKey = neighborKey(-1)
    const nextKey = neighborKey(1)
    const issueCommands: NonNullable<CommandContext["issue"]> = {
        key,
        isDeleted,
        previousKey,
        nextKey,
        remove: onDelete,
        restore,
        addSubIssue: () =>
            openOverlay("createIssue", {
                parent: { issue_id: issue.issue_id, key, project_id: project.project_id },
            }),
        openPicker: pickers.setOpen,
    }
    issueCommandsRef.current = issueCommands
    const header = (
        <>
            <IssueCommands key={isDeleted ? "deleted" : "live"} issue={issueCommands} />
            <IssueHeader
                workspace={workspace}
                projectKey={project.key}
                projectName={project.name}
                issueKey={key}
                parentKey={parent && formatIssueKey(project, parent)}
                title={issue.title}
                status={statuses.find((candidate) => candidate.status_id === issue.status_id)}
                previousKey={previousKey}
                nextKey={nextKey}
                getActions={getActions}
            />
        </>
    )

    if (isDeleted) {
        return (
            <>
                {header}
                <EmptyState
                    icon={<Trash2 />}
                    title={`${key} is deleted`}
                    action={
                        <div className="flex items-center gap-2">
                            <Button
                                variant="ghost"
                                render={
                                    <Link
                                        to="/$workspace/projects/$key/$section"
                                        params={{ workspace, key: project.key, section: "issues" }}
                                    />
                                }
                            >
                                Back to issues
                            </Button>
                            <Button onClick={restore}>Restore</Button>
                        </div>
                    }
                />
            </>
        )
    }

    return (
        <>
            {header}
            <PickerSplitView
                pickers={pickers}
                asideLabel="Properties"
                asideFirstWhenStacked
                storageKey="denrei.issue.properties"
                asideSummary={<IssueSummary issue={issue} statuses={statuses} people={people} />}
                main={
                    <IssueMain
                        issue={issue}
                        onChange={onChange}
                        error={error}
                        references={references}
                        renderReference={renderLinkedReference}
                        upload={upload}
                        resolveFile={resolveFile}
                    >
                        <IssueRelationsSection
                            workspace={workspace}
                            project_id={project.project_id}
                            issue_id={issue.issue_id}
                            statuses={statuses}
                        />
                        {subIssuesSection}
                        <IssueReferences
                            items={attachments.items}
                            onPick={openPicker}
                            onDropFiles={attachments.addFiles}
                            onAddLink={attachments.addLink}
                            onSummaryChange={attachments.setSummary}
                            onRemove={attachments.remove}
                        />
                        <MentionedIn workspace={workspace} projectId={project.project_id} issueId={issue.issue_id} />
                        {feedSection}
                        {picker}
                    </IssueMain>
                }
                aside={
                    <IssueAside
                        pickers={pickers}
                        workspace={workspace}
                        issue={issue}
                        projectKey={project.key}
                        issues={issues}
                        epics={epics}
                        statuses={statuses}
                        people={people}
                        assignable={assignable}
                        agents={agents}
                        labels={labels}
                        onChange={onChange}
                    />
                }
            />
        </>
    )
}

type PickerSplitViewProps = Omit<SplitViewProps, "asideForcedOpen"> & { pickers: PickerStore }

function PickerSplitView({ pickers, ...props }: PickerSplitViewProps) {
    const isPickerOpen = useSyncExternalStore(pickers.subscribe, () => pickers.getOpen() !== null)
    return <SplitView {...props} asideForcedOpen={isPickerOpen} />
}

type IssueAsideProps = Omit<IssuePropertiesProps, "open" | "onOpenChange" | "children"> & { pickers: PickerStore }

const IssueAside = memo(function IssueAside({ pickers, ...props }: IssueAsideProps) {
    const { open, openChange } = usePickerOpen(pickers)
    return (
        <IssueProperties {...props} open={open} onOpenChange={openChange}>
            <IssueRelationsAside
                workspace={props.workspace}
                project_id={props.issue.project_id}
                issue_id={props.issue.issue_id}
                statuses={props.statuses}
                open={open}
                onOpenChange={openChange}
            />
        </IssueProperties>
    )
})

type IssueCommandsProps = { issue: NonNullable<CommandContext["issue"]> }

// Remounted when the issue is deleted or restored, so the hotkeys rebind.
function IssueCommands({ issue }: IssueCommandsProps) {
    usePageCommandContext({ issue })
    return null
}

type IssueFeedProps = Omit<
    IssueActivityProps,
    "comments" | "activity" | "currentUserId" | "canManage" | "onPost" | "onDelete" | "onReact"
> & {
    viewer: IssuePageViewer
    workspace: string
    projectId: string
    issueId: string
}

const reportFailure = (failure: unknown) =>
    toast.add({ title: failure instanceof Error ? failure.message : "Could not save the change", type: "error" })

function IssueFeed({ viewer, workspace, projectId, issueId, ...props }: IssueFeedProps) {
    const { resolveFile, upload } = useFileTransfer(workspace)
    const { comments, activity, post, remove, react } = useIssueFeed(workspace, projectId, issueId)

    return (
        <IssueActivity
            {...props}
            resolveFile={resolveFile}
            upload={upload}
            comments={comments}
            activity={activity}
            currentUserId={viewer.user_id}
            canManage={MANAGER_ROLES.includes(viewer.role)}
            onPost={post}
            onDelete={(commentId) => remove(commentId).catch(reportFailure)}
            onReact={(commentId, emoji, isReacting) => react(commentId, emoji, isReacting).catch(reportFailure)}
        />
    )
}

type IssueViewProps = { issue: IssueData; statuses: readonly StatusData[]; people: readonly PersonOption[] }

function IssueSummary({ issue, statuses, people }: IssueViewProps) {
    const status = statuses.find((candidate) => candidate.status_id === issue.status_id)
    const assignee = people.find((person) => person.id === issue.assignee_id)
    return (
        <>
            <StatusIcon status={status} />
            <PriorityIcon priority={issue.priority} />
            <Person person={assignee} size={16} />
        </>
    )
}

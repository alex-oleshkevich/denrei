import { EmptyState } from "@denrei/kit/components/app/chrome"
import { Person } from "@denrei/kit/components/app/people"
import type { PersonOption } from "@denrei/kit/components/app/pickers"
import { PropStrip } from "@denrei/kit/components/app/properties"
import { PullRequestsGroup } from "@denrei/kit/components/app/pull-requests"
import { SplitView } from "@denrei/kit/components/app/responsive"
import { ErrorState, NotFoundState } from "@denrei/kit/components/app/route-states"
import { Button, buttonVariants } from "@denrei/kit/components/ui/button"
import { toast } from "@denrei/kit/components/ui/toast"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { Link, useLocation, useNavigate } from "@tanstack/react-router"
import { Trash2 } from "lucide-react"
import {
    cloneElement,
    createContext,
    memo,
    type ReactNode,
    use,
    useCallback,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from "react"
import { type CommandContext, commandActions, commandIdsOf, openOverlay, usePageCommandContext } from "@/commands"
import { useProjectApps } from "@/features/apps"
import { useIssueEnvironments } from "@/features/environments/environments-data"
import { IssueEnvironments } from "@/features/environments/IssueEnvironments"
import { IssueMockupsGroup } from "@/features/plans/design/mockups/IssueMockups"
import { type ProjectData, useWorkspaceProjects } from "@/features/projects"
import { LateFixDialog } from "@/features/releases/LateFixDialog"
import { useProjectReleases } from "@/features/releases/releases-data"
import { DetailLoading } from "@/layouts/DetailLoading"
import { ShellHeader } from "@/layouts/PanelLayout"
import { ApiError } from "@/lib/api"
import { MANAGER_ROLES } from "@/lib/roles"
import { useFileTransfer } from "@/lib/uploads"
import type { EvidenceSources } from "./CriterionEvidence"
import { useProjectEpics } from "./epics-data"
import { IssueActivity, type IssueActivityProps } from "./IssueActivity"
import { IssueCriteriaConnected, type IssueCriteriaConnectedProps } from "./IssueCriteriaConnected"
import { IssueHeader } from "./IssueHeader"
import { IssueMain } from "./IssueMain"
import { IssueProperties, type IssuePropertiesProps } from "./IssueProperties"
import { IssueReferences, useFilePicker } from "./IssueReferences"
import { IssueRelationsSection } from "./IssueRelationsConnected"
import { IssueSessions, type IssueSessionsProps } from "./IssueSessions"
import { IssueSubIssues } from "./IssueSubIssues"
import { useIssueFeed } from "./issue-feed-data"
import { issueKey as formatIssueKey, issueErrorMessage, reportIssueError } from "./issue-format"
import { PriorityIcon, StatusIcon } from "./issue-icons"
import { useWorkspacePeople } from "./issue-people"
import { useReferenceChips, useReferenceSources } from "./issue-references"
import { useIssueSessions } from "./issue-sessions-data"
import {
    AVATAR_SIZE,
    type IssueChange,
    type IssueData,
    listOrder,
    type StatusData,
    useCreateIssue,
    useProjectIssues,
} from "./issues-data"
import { useWorkspaceLabels } from "./labels-data"
import { MentionedIn } from "./MentionedIn"
import { useIssuePullRequests } from "./pull-requests-data"
import { useIssueReferences } from "./references-data"
import { SectionStatus } from "./SectionStatus"
import {
    createPickerStore,
    type PickerStore,
    type PropertyPicker,
    usePickerOpen,
    usePickerSheet,
} from "./use-issue-properties"
import { useIssueRemoval } from "./use-issue-removal"
import { useReleaseChange } from "./use-release-change"

const ISSUE_COMMAND_IDS = commandIdsOf("issue")
// On phones these have no chip, so their pickers live in the "More" sheet.
const MORE_SHEET_PICKERS: readonly PropertyPicker[] = [
    "type",
    "delegate",
    "reporter",
    "parent",
    "epic",
    "apps",
    "release",
]

export type IssuePageViewer = { user_id: string; role: string }

export type IssuePageProps = { workspace: string; issueKey: string; viewer: IssuePageViewer }

function parseKey(key: string): { projectKey: string; number: number } | undefined {
    const dash = key.lastIndexOf("-")
    const number = Number(key.slice(dash + 1))
    if (dash < 1 || !Number.isInteger(number) || number < 1) return undefined
    return { projectKey: key.slice(0, dash).toUpperCase(), number }
}

export function IssuePage({ workspace, issueKey, viewer }: IssuePageProps) {
    const { projects, isLoading, error } = useWorkspaceProjects(workspace)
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
    if (parsed && isLoading) return <DetailLoading label="Loading issue" />
    if (error)
        return (
            <ErrorState
                message={error instanceof Error ? error.message : undefined}
                onReload={() => location.reload()}
                home={<Link to="/$workspace/" params={{ workspace }} />}
            />
        )
    return <IssueNotFound workspace={workspace} />
}

type IssuePropStripProps = { pickers: PickerStore; more: ReactNode; children: ReactNode }

function IssuePropStrip({ pickers, more, children }: IssuePropStripProps) {
    const [isMoreOpen, setMoreOpen] = usePickerSheet(pickers)
    return (
        <PropStrip more={more} moreOpen={isMoreOpen} onMoreOpenChange={setMoreOpen}>
            {children}
        </PropStrip>
    )
}

function IssueNotFound({ workspace }: { workspace: string }) {
    return (
        <>
            <ShellHeader crumbs={[{ label: "Issue not found" }]} />
            <NotFoundState line="Issue not found" home={<Link to="/$workspace/" params={{ workspace }} />} />
        </>
    )
}

type ProjectIssuePageProps = { workspace: string; project: ProjectData; number: number; viewer: IssuePageViewer }

function ProjectIssuePage({ workspace, project, number, viewer }: ProjectIssuePageProps) {
    const navigate = useNavigate()
    const { issues, allIssues, statuses, isLoading, updateIssue, deleteIssue, restoreIssue, loadIssueByKey } =
        useProjectIssues(workspace, project.project_id)
    const { epics } = useProjectEpics(workspace, project.project_id)
    const { releases, reloadRelease } = useProjectReleases(workspace, project.project_id)
    const { apps } = useProjectApps(workspace, project.project_id)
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
    const [morePickers] = useState(createPickerStore)
    const [loadError, setLoadError] = useState<unknown>()
    const [isAddingCriterion, setAddingCriterion] = useState(false)
    const isMobile = useIsMobile()

    useEffect(() => {
        if (isLoading || issue) return
        loadIssueByKey(key).catch(setLoadError)
    }, [isLoading, issue, key, loadIssueByKey])

    const issueId = issue?.issue_id
    const issueSessions = useIssueSessions(workspace, key, issueId)
    const failedSession = issueSessions.sessions.find((session) => session.can_run_again)
    const issueCommandsRef = useRef<CommandContext["issue"]>(undefined)
    const getActions = useCallback(
        () => commandActions(ISSUE_COMMAND_IDS, { navigate, workspace, issue: issueCommandsRef.current }),
        [navigate, workspace],
    )
    const { save, lateFix } = useReleaseChange({
        releases,
        reloadRelease,
        projectKey: project.key,
        issues,
        statuses,
    })
    const failedToast = useRef<string>(undefined)
    const onChange = useCallback(
        (change: IssueChange) => {
            if (!issueId) return
            return save(change, (next) => updateIssue(issueId, next), issueId).then(
                (isSaved) => {
                    if (isSaved && failedToast.current) toast.close(failedToast.current)
                    return isSaved
                },
                (failure) => {
                    failedToast.current = toast.add({ title: issueErrorMessage(failure), type: "error" })
                    return false
                },
            )
        },
        [issueId, updateIssue, save],
    )

    const changeSubIssue = useCallback(
        (subIssueId: string, change: IssueChange) =>
            updateIssue(subIssueId, change).catch((failure) => reportIssueError(failure)),
        [updateIssue],
    )
    const createSubIssue = useCallback(
        (title: string) =>
            createIssue({ title, type: "task", parent_id: issueId }).catch((failure) =>
                reportIssueError(failure, "Could not create the sub-issue"),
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
                    releases={releases}
                    apps={apps}
                    epics={epics}
                    references={references}
                    renderReference={renderLinkedReference}
                />
            ),
        [
            viewer,
            workspace,
            project.project_id,
            issueId,
            people,
            statuses,
            labels,
            releases,
            apps,
            epics,
            references,
            renderLinkedReference,
        ],
    )

    const { remove, restore: restoreById } = useIssueRemoval({ deleteIssue, restoreIssue })
    const restore = useCallback(() => restoreById(issueId ?? ""), [issueId, restoreById])
    const onDelete = useCallback(() => remove(issueId ?? "", key), [issueId, remove, key])
    const neighborKey = (offset: number) => {
        const neighbor = position >= 0 ? ordered[position + offset] : undefined
        return neighbor && formatIssueKey(project, neighbor)
    }
    const isDeleted = Boolean(issue?.deleted_at)
    const previousKey = neighborKey(-1)
    const nextKey = neighborKey(1)
    const issueCommands: CommandContext["issue"] = issue
        ? {
              key,
              title: issue.title,
              isDeleted,
              previousKey,
              nextKey,
              remove: onDelete,
              restore,
              addSubIssue: () =>
                  openOverlay("createIssue", {
                      parent: { issue_id: issue.issue_id, key, project_id: project.project_id },
                  }),
              addCriterion: () => setAddingCriterion(true),
              runAgain: failedSession && (() => issueSessions.onRunAgain(failedSession.session_id)),
              openPicker: (kind) => {
                  const store = isMobile && MORE_SHEET_PICKERS.includes(kind) ? morePickers : pickers
                  store.setOpen(kind)
              },
          }
        : undefined
    useLayoutEffect(() => {
        issueCommandsRef.current = issueCommands
    })

    if (!issue || !issueCommands) {
        if (loadError === undefined) return <DetailLoading label="Loading issue" />
        if (loadError instanceof ApiError && loadError.status === 404) return <IssueNotFound workspace={workspace} />
        return (
            <ErrorState
                message={loadError instanceof Error ? loadError.message : undefined}
                onReload={() => location.reload()}
                home={<Link to="/$workspace/" params={{ workspace }} />}
            />
        )
    }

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
                            <Link
                                to="/$workspace/projects/$key/$section"
                                params={{ workspace, key: project.key, section: "issues" }}
                                className={buttonVariants({ variant: "ghost" })}
                            >
                                Back to issues
                            </Link>
                            <Button onClick={restore}>Restore</Button>
                        </div>
                    }
                />
            </>
        )
    }

    const aside = (
        <IssueAside
            withRelated={!isMobile}
            sessions={issueSessions}
            pickers={pickers}
            workspace={workspace}
            issue={issue}
            projectKey={project.key}
            issues={issues}
            epics={epics}
            releases={releases}
            apps={apps}
            statuses={statuses}
            people={people}
            assignable={assignable}
            agents={agents}
            labels={labels}
            onChange={onChange}
        />
    )

    return (
        <IssueRelatedProvider workspace={workspace} issueKey={key} issueId={issue.issue_id}>
            {header}
            {lateFix && <LateFixDialog {...lateFix} />}
            <SplitView
                asideLabel="Properties"
                asideFirstWhenStacked
                storageKey="denrei.issue.properties"
                asideSummary={<IssueSummary issue={issue} statuses={statuses} people={people} />}
                main={
                    <IssueMain
                        issue={issue}
                        onChange={onChange}
                        references={references}
                        renderReference={renderLinkedReference}
                        upload={upload}
                        resolveFile={resolveFile}
                        properties={
                            isMobile && (
                                <IssuePropStrip
                                    pickers={morePickers}
                                    more={cloneElement(aside, { pickers: morePickers })}
                                >
                                    {aside}
                                </IssuePropStrip>
                            )
                        }
                    >
                        <IssueRelationsSection
                            pickers={pickers}
                            workspace={workspace}
                            project_id={project.project_id}
                            issue_id={issue.issue_id}
                            statuses={statuses}
                        />
                        {isMobile && (
                            <div className="mt-6 empty:hidden">
                                <IssueSessions
                                    {...issueSessions}
                                    workspace={workspace}
                                    delegateId={issue.delegate_id}
                                    isLoading={false}
                                />
                                <IssuePullRequests withLoading={false} />
                                <IssueEnvironmentsGroup workspace={workspace} withLoading={false} />
                                <IssueMockupsGroup
                                    workspace={workspace}
                                    issueKey={key}
                                    issueId={issue.issue_id}
                                    withLoading={false}
                                />
                            </div>
                        )}
                        <IssueCriteriaWithEvidence
                            workspace={workspace}
                            project_id={project.project_id}
                            issue_id={issue.issue_id}
                            isAdding={isAddingCriterion}
                            references={
                                attachments.isLoading || (attachments.hasError && !attachments.items.length)
                                    ? undefined
                                    : attachments.items
                            }
                            onAddingChange={setAddingCriterion}
                        />
                        {subIssuesSection}
                        <SectionStatus
                            label="attachments"
                            isLoading={attachments.isLoading}
                            hasError={attachments.hasError}
                            onRetry={attachments.retry}
                        />
                        <SectionStatus
                            label="files"
                            verb="Uploading"
                            isLoading={attachments.isUploading}
                            hasError={false}
                        />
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
                aside={!isMobile && aside}
            />
        </IssueRelatedProvider>
    )
}

type IssueRelated = {
    pullRequests: ReturnType<typeof useIssuePullRequests>
    environments: Pick<ReturnType<typeof useIssueEnvironments>, "data" | "isLoading" | "isError" | "refetch">
}

const IssueRelatedContext = createContext<IssueRelated | null>(null)

const useIssueRelated = () => use(IssueRelatedContext) as IssueRelated

type IssueRelatedProviderProps = { workspace: string; issueKey: string; issueId: string; children: ReactNode }

// Fetched once here: a second subscriber would request each live change twice.
function IssueRelatedProvider({ workspace, issueKey, issueId, children }: IssueRelatedProviderProps) {
    const { pullRequests, isLoading, hasError, onRetry } = useIssuePullRequests(workspace, issueKey, issueId)
    const environments = useIssueEnvironments(workspace, issueKey, issueId)
    const { data, isLoading: isLoadingEnvironments, isError, refetch } = environments
    const related = useMemo(
        () => ({
            pullRequests: { pullRequests, isLoading, hasError, onRetry },
            environments: { data, isLoading: isLoadingEnvironments, isError, refetch },
        }),
        [pullRequests, isLoading, hasError, onRetry, data, isLoadingEnvironments, isError, refetch],
    )
    return <IssueRelatedContext value={related}>{children}</IssueRelatedContext>
}

type IssueCriteriaWithEvidenceProps = Omit<IssueCriteriaConnectedProps, "sources"> & {
    references?: EvidenceSources["references"]
}

function IssueCriteriaWithEvidence({ references, ...props }: IssueCriteriaWithEvidenceProps) {
    const { pullRequests, environments } = useIssueRelated()
    const sources = useMemo(
        () => ({
            pullRequests: pullRequests.isLoading ? undefined : pullRequests.pullRequests,
            environments: environments.isLoading ? undefined : (environments.data ?? []),
            references,
        }),
        [pullRequests, environments, references],
    )
    return <IssueCriteriaConnected {...props} sources={sources} />
}

type IssueAsideProps = Omit<IssuePropertiesProps, "open" | "onOpenChange" | "children"> & {
    pickers: PickerStore
    sessions: Omit<IssueSessionsProps, "workspace" | "delegateId">
    withRelated?: boolean
}

const IssueAside = memo(function IssueAside({ pickers, sessions, withRelated, ...props }: IssueAsideProps) {
    const { open, openChange } = usePickerOpen(pickers)
    return (
        <IssueProperties {...props} open={open} onOpenChange={openChange}>
            {withRelated && (
                <>
                    <IssueSessions {...sessions} workspace={props.workspace} delegateId={props.issue.delegate_id} />
                    <IssuePullRequests />
                    <IssueEnvironmentsGroup workspace={props.workspace} />
                    <IssueMockupsGroup
                        workspace={props.workspace}
                        issueKey={`${props.projectKey}-${props.issue.number}`}
                        issueId={props.issue.issue_id}
                    />
                </>
            )}
        </IssueProperties>
    )
})

type IssuePullRequestsProps = { withLoading?: boolean }

const IssuePullRequests = memo(function IssuePullRequests({ withLoading = true }: IssuePullRequestsProps) {
    const group = useIssueRelated().pullRequests
    return <PullRequestsGroup {...group} isLoading={withLoading && group.isLoading} />
})

type IssueEnvironmentsGroupProps = { workspace: string; withLoading?: boolean }

const IssueEnvironmentsGroup = memo(function IssueEnvironmentsGroup({
    workspace,
    withLoading = true,
}: IssueEnvironmentsGroupProps) {
    const { data, isLoading, isError, refetch } = useIssueRelated().environments
    return (
        <IssueEnvironments
            environments={data ?? []}
            isLoading={withLoading && isLoading}
            hasError={isError}
            onRetry={() => void refetch()}
            environmentLink={({ project_key, environment_id }) => (
                <Link
                    to="/$workspace/projects/$key/environments"
                    params={{ workspace, key: project_key }}
                    search={{ environment: environment_id }}
                />
            )}
        />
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
    "comments" | "activity" | "linkedCommentId" | "currentUserId" | "canManage" | "onPost" | "onDelete" | "onReact"
> & {
    viewer: IssuePageViewer
    workspace: string
    projectId: string
    issueId: string
}

function IssueFeed({ viewer, workspace, projectId, issueId, ...props }: IssueFeedProps) {
    const { resolveFile, upload } = useFileTransfer(workspace)
    const { comments, activity, isLoading, hasError, retry, post, remove, react } = useIssueFeed(
        workspace,
        projectId,
        issueId,
    )
    const linkedCommentId = useLocation({ select: ({ hash }) => /^comment-(.+)$/.exec(hash)?.[1] })

    return (
        <IssueActivity
            {...props}
            linkedCommentId={linkedCommentId}
            status={<SectionStatus label="activity" isLoading={isLoading} hasError={hasError} onRetry={retry} />}
            resolveFile={resolveFile}
            upload={upload}
            comments={comments}
            activity={activity}
            currentUserId={viewer.user_id}
            canManage={MANAGER_ROLES.includes(viewer.role)}
            onPost={post}
            onDelete={(commentId) => remove(commentId).catch((failure) => reportIssueError(failure))}
            onReact={(commentId, emoji, isReacting) =>
                react(commentId, emoji, isReacting).catch((failure) => reportIssueError(failure))
            }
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
            <Person person={assignee} size={AVATAR_SIZE} />
        </>
    )
}

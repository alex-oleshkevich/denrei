import { EmptyState } from "@denrei/kit/components/app/chrome"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { useNavigate } from "@tanstack/react-router"
import { CircleDot } from "lucide-react"
import { type ReactNode, Suspense, useCallback, useContext, useMemo, useState } from "react"
import { openOverlay } from "@/commands"
import { useProjectApps } from "@/features/apps"
import type { ProjectData } from "@/features/projects"
import { LateFixDialog } from "@/features/releases/LateFixDialog"
import { useProjectReleases } from "@/features/releases/releases-data"
import { lazyPart } from "@/lib/lazy-part"
import { useProjectEpics } from "./epics-data"
import { IssueList, IssueListError, IssueListLoading } from "./IssueList"
import { IssuePeek } from "./IssuePeek"
import { issueKey, reportIssueError } from "./issue-format"
import { useWorkspacePeople } from "./issue-people"
import { useProjectSpend } from "./issue-spend-data"
import { type IssueChange, type IssueData, useProjectIssues, useTrackerIssues } from "./issues-data"
import { projectLabels, useWorkspaceLabels } from "./labels-data"
import { useProjectPullRequests } from "./pull-requests-data"
import { type IssueFocus, TrackerNavigation } from "./tracker-navigation"
import { useIssueRemoval } from "./use-issue-removal"
import { useReleaseChange } from "./use-release-change"
import { filterIssues, ISSUE_TAB_EMPTY_TITLES, type IssueViewSearch } from "./view-search"

const IssueBoard = lazyPart(() => import("./IssueBoard"), "IssueBoard")
const RELEASE_LIST_VIEW: IssueViewSearch = { hide: ["release", "pull_request", "spend"] }

export type ProjectIssuesProps = {
    workspace: string
    project: ProjectData
    search?: IssueViewSearch
    epicId?: string
    blocked?: boolean
    focus?: IssueFocus
    releaseId?: string
    /** The issues of the whole project, when the list shows one release. */
    otherIssues?: readonly IssueData[]
    empty?: ReactNode
}

export function ProjectIssues({
    workspace,
    project,
    search,
    epicId,
    blocked,
    focus,
    releaseId,
    otherIssues,
    empty,
}: ProjectIssuesProps) {
    const navigate = useNavigate()
    const tracker = useContext(TrackerNavigation)
    const {
        issues: projectIssues,
        allIssues,
        statuses,
        isLoading,
        error,
        retry,
        updateIssue,
        deleteIssue,
        restoreIssue,
    } = useProjectIssues(workspace, project.project_id, releaseId)
    const membership = useTrackerIssues(workspace, project.project_id, {
        epicId,
        blocked,
        focusId: focus?.focus_issue_id,
    })
    const filtered = membership.data
    const scopedIssues = useMemo(() => {
        if (filtered) {
            // The server owns membership and order. The shared collection may have newer local edits.
            const current = new Map(allIssues.map((issue) => [issue.issue_id, issue]))
            return filtered
                .map((issue) => current.get(issue.issue_id) ?? issue)
                .filter((issue) => !issue.deleted_at && (!epicId || issue.epic_id === epicId))
        }
        if (releaseId) return projectIssues.filter((issue) => issue.release_id === releaseId)
        return projectIssues
    }, [projectIssues, allIssues, epicId, filtered, releaseId])
    const issues = useMemo(
        () => (search ? filterIssues(scopedIssues, statuses, search) : scopedIssues),
        [scopedIssues, statuses, search],
    )
    const { epics } = useProjectEpics(workspace, project.project_id)
    const { releases, reloadRelease, isLoading: isLoadingReleases } = useProjectReleases(workspace, project.project_id)
    const { apps, isLoading: isLoadingApps } = useProjectApps(workspace, project.project_id)
    const { people, assignable, agents, isLoading: isLoadingPeople } = useWorkspacePeople(workspace)
    const labels = useWorkspaceLabels(workspace)
    const pullRequests = useProjectPullRequests(workspace, project.project_id)
    const spend = useProjectSpend(workspace, project.project_id)
    const offeredLabels = useMemo(() => projectLabels(labels, project.project_id), [labels, project.project_id])
    const [peekedId, setPeekedId] = useState<string>()
    const isLoadingGroups =
        (search?.groupBy === "release" && isLoadingReleases) || (search?.groupBy === "app" && isLoadingApps)
    const isMobile = useIsMobile()

    const { save, lateFix } = useReleaseChange({
        releases,
        reloadRelease,
        projectKey: project.key,
        issues: projectIssues,
        otherIssues,
        statuses,
    })
    const onChange = useCallback(
        (issueId: string, change: IssueChange) =>
            save(change, (next) => updateIssue(issueId, next), issueId).catch((caught) => {
                reportIssueError(caught)
                return false
            }),
        [updateIssue, save],
    )

    const { remove } = useIssueRemoval({ deleteIssue, restoreIssue })
    const createIssue = (statusId?: string) => openOverlay("createIssue", { projectId: project.project_id, statusId })
    const openIssue = (issue: IssueData) => {
        const key = issueKey(project, issue)
        if (tracker) return tracker.openIssue(key, issue.issue_id)
        return navigate({ to: "/$workspace/issue/$key", params: { workspace, key } })
    }
    const peekIssue = (issue: IssueData) =>
        isMobile || tracker
            ? openIssue(issue)
            : setPeekedId((current) => (current === issue.issue_id ? undefined : issue.issue_id))
    const deleteFromView = (issue: IssueData) => {
        setPeekedId((current) => (current === issue.issue_id ? undefined : current))
        remove(issue.issue_id, issueKey(project, issue))
    }
    const followCursor = (issue: IssueData) => setPeekedId((current) => current && issue.issue_id)
    const shownEmpty =
        empty ??
        (search && scopedIssues.length > 0 ? (
            <EmptyState
                icon={<CircleDot />}
                title={ISSUE_TAB_EMPTY_TITLES[search.tab ?? "active"]}
                description={
                    search.tab === "all"
                        ? "Display options hide the completed issues."
                        : "Other tabs show the rest of this project's issues."
                }
            />
        ) : undefined)

    if (membership.isError)
        return <IssueListError message="Could not load issues" onRetry={() => void membership.refetch()} />
    if (!filtered && (epicId || blocked || focus?.focus_issue_id)) return <IssueListLoading />

    return (
        <>
            {search?.layout === "board" ? (
                <Suspense fallback={<IssueListLoading />}>
                    <IssueBoard
                        focus={focus}
                        workspace={workspace}
                        projectKey={project.key}
                        issues={issues}
                        statuses={statuses}
                        people={people}
                        assignable={assignable}
                        agents={agents}
                        labels={offeredLabels}
                        epics={epics}
                        releases={releases}
                        apps={apps}
                        pullRequests={pullRequests}
                        spend={spend}
                        search={search}
                        isLoading={isLoading || isLoadingGroups}
                        error={error?.message}
                        onRetry={retry}
                        hasSubIssues={(issue_id) => projectIssues.some((issue) => issue.parent_id === issue_id)}
                        onChange={onChange}
                        onOpen={openIssue}
                        onPeek={peekIssue}
                        onDelete={deleteFromView}
                        empty={shownEmpty}
                        onCreate={epicId || releaseId ? undefined : () => createIssue()}
                    />
                </Suspense>
            ) : (
                <IssueList
                    focus={focus}
                    workspace={workspace}
                    projectKey={project.key}
                    issues={issues}
                    statuses={statuses}
                    people={people}
                    assignable={assignable}
                    agents={agents}
                    labels={labels}
                    epics={epics}
                    releases={releases}
                    apps={apps}
                    pullRequests={pullRequests}
                    spend={spend}
                    search={releaseId ? RELEASE_LIST_VIEW : search}
                    isLoading={isLoading || isLoadingGroups || (search?.groupBy === "assignee" && isLoadingPeople)}
                    error={error?.message}
                    onRetry={retry}
                    onChange={onChange}
                    onOpen={openIssue}
                    onPeek={peekIssue}
                    onCursorMove={followCursor}
                    onDelete={deleteFromView}
                    empty={shownEmpty}
                    onCreate={epicId || releaseId ? undefined : createIssue}
                />
            )}
            <IssuePeek
                workspace={workspace}
                project={project}
                releaseId={releaseId}
                issueId={peekedId}
                epics={epics}
                releases={releases}
                apps={apps}
                reloadRelease={reloadRelease}
                onClose={() => setPeekedId(undefined)}
            />
            {lateFix && <LateFixDialog {...lateFix} />}
        </>
    )
}

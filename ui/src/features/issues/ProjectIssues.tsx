import { useNavigate } from "@tanstack/react-router"
import { type ReactNode, useCallback, useMemo, useState } from "react"
import { openOverlay } from "@/commands"
import type { ProjectData } from "@/features/projects"
import { useProjectEpics } from "./epics-data"
import { IssueBoard } from "./IssueBoard"
import { IssueList } from "./IssueList"
import { IssuePeek } from "./IssuePeek"
import { issueKey, reportIssueError } from "./issue-format"
import { useWorkspacePeople } from "./issue-people"
import { type IssueChange, type IssueData, useProjectIssues } from "./issues-data"
import { projectLabels, useWorkspaceLabels } from "./labels-data"
import { useIssueRemoval } from "./use-issue-removal"
import { filterIssues, type IssueViewSearch } from "./view-search"

export type ProjectIssuesProps = {
    workspace: string
    project: ProjectData
    search?: IssueViewSearch
    epicId?: string
    empty?: ReactNode
}

export function ProjectIssues({ workspace, project, search, epicId, empty }: ProjectIssuesProps) {
    const navigate = useNavigate()
    const {
        issues: projectIssues,
        statuses,
        isLoading,
        error,
        updateIssue,
        deleteIssue,
        restoreIssue,
    } = useProjectIssues(workspace, project.project_id)
    const issues = useMemo(() => {
        const filtered = search ? filterIssues(projectIssues, statuses, search) : projectIssues
        return epicId ? filtered.filter((issue) => issue.epic_id === epicId) : filtered
    }, [projectIssues, statuses, search, epicId])
    const { epics } = useProjectEpics(workspace, project.project_id)
    const { people, assignable, agents, isLoading: isLoadingPeople } = useWorkspacePeople(workspace)
    const labels = useWorkspaceLabels(workspace)
    const offeredLabels = useMemo(() => projectLabels(labels, project.project_id), [labels, project.project_id])
    const [peekedId, setPeekedId] = useState<string>()

    const onChange = useCallback(
        (issueId: string, change: IssueChange) =>
            updateIssue(issueId, change).then(
                () => true,
                (caught) => {
                    reportIssueError(caught)
                    return false
                },
            ),
        [updateIssue],
    )

    const { remove } = useIssueRemoval({ deleteIssue, restoreIssue })
    const openIssue = (issue: IssueData) =>
        navigate({ to: "/$workspace/issue/$key", params: { workspace, key: issueKey(project, issue) } })
    const peekIssue = (issue: IssueData) =>
        setPeekedId((current) => (current === issue.issue_id ? undefined : issue.issue_id))
    const deleteFromView = (issue: IssueData) => {
        setPeekedId((current) => (current === issue.issue_id ? undefined : current))
        remove(issue.issue_id, issueKey(project, issue))
    }
    const followCursor = (issue: IssueData) => setPeekedId((current) => current && issue.issue_id)

    return (
        <>
            {search?.layout === "board" ? (
                <IssueBoard
                    workspace={workspace}
                    projectKey={project.key}
                    issues={issues}
                    statuses={statuses}
                    people={people}
                    assignable={assignable}
                    agents={agents}
                    labels={offeredLabels}
                    epics={epics}
                    search={search}
                    isLoading={isLoading}
                    error={error?.message}
                    onChange={onChange}
                    onOpen={openIssue}
                    onPeek={peekIssue}
                    onDelete={deleteFromView}
                    empty={empty}
                    onCreate={epicId ? undefined : () => openOverlay("createIssue", {})}
                />
            ) : (
                <IssueList
                    workspace={workspace}
                    projectKey={project.key}
                    issues={issues}
                    statuses={statuses}
                    people={people}
                    assignable={assignable}
                    agents={agents}
                    labels={labels}
                    epics={epics}
                    search={search}
                    isLoading={isLoading || (search?.groupBy === "assignee" && isLoadingPeople)}
                    error={error?.message}
                    onChange={onChange}
                    onOpen={openIssue}
                    onPeek={peekIssue}
                    onCursorMove={followCursor}
                    onDelete={deleteFromView}
                    empty={empty}
                    onCreate={epicId ? undefined : (statusId) => openOverlay("createIssue", { statusId })}
                />
            )}
            <IssuePeek
                workspace={workspace}
                project={project}
                issueId={peekedId}
                epics={epics}
                onClose={() => setPeekedId(undefined)}
            />
        </>
    )
}

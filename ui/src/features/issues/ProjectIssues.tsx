import { toast } from "@denrei/kit/components/ui/toast"
import { useNavigate } from "@tanstack/react-router"
import { useCallback, useState } from "react"
import { openOverlay } from "@/commands"
import type { ProjectData } from "@/features/projects"
import { IssueBoard } from "./IssueBoard"
import { IssueList } from "./IssueList"
import { IssuePeek } from "./IssuePeek"
import { issueKey } from "./issue-format"
import { useWorkspacePeople } from "./issue-people"
import { type IssueChange, type IssueData, useProjectIssues } from "./issues-data"
import { useWorkspaceLabels } from "./labels-data"
import type { IssueViewSearch } from "./view-search"

export type ProjectIssuesProps = { workspace: string; project: ProjectData; search?: IssueViewSearch }

export function ProjectIssues({ workspace, project, search }: ProjectIssuesProps) {
    const navigate = useNavigate()
    const { issues, statuses, isLoading, error, updateIssue } = useProjectIssues(workspace, project.project_id)
    const { people, assignable } = useWorkspacePeople(workspace)
    const labels = useWorkspaceLabels(workspace)
    const [peekedId, setPeekedId] = useState<string>()

    const onChange = useCallback(
        (issueId: string, change: IssueChange) => {
            updateIssue(issueId, change).catch((caught) =>
                toast.add({
                    title: caught instanceof Error ? caught.message : "Could not save the change",
                    type: "error",
                }),
            )
        },
        [updateIssue],
    )

    const openIssue = (issue: IssueData) =>
        navigate({ to: "/$workspace/issue/$key", params: { workspace, key: issueKey(project, issue) } })
    const peekIssue = (issue: IssueData) => setPeekedId(issue.issue_id)

    return (
        <>
            {search?.layout === "board" ? (
                <IssueBoard
                    workspace={workspace}
                    projectKey={project.key}
                    issues={issues}
                    statuses={statuses}
                    people={people}
                    labels={labels}
                    search={search}
                    isLoading={isLoading}
                    error={error?.message}
                    onChange={onChange}
                    onOpen={openIssue}
                    onPeek={peekIssue}
                />
            ) : (
                <IssueList
                    workspace={workspace}
                    projectKey={project.key}
                    issues={issues}
                    statuses={statuses}
                    people={people}
                    assignable={assignable}
                    labels={labels}
                    search={search}
                    isLoading={isLoading}
                    error={error?.message}
                    onChange={onChange}
                    onOpen={openIssue}
                    onPeek={peekIssue}
                    onCreate={(statusId) => openOverlay("createIssue", { statusId })}
                />
            )}
            <IssuePeek
                workspace={workspace}
                project={project}
                issueId={peekedId}
                onClose={() => setPeekedId(undefined)}
            />
        </>
    )
}

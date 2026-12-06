import { toast } from "@denrei/kit/components/ui/toast"
import { useNavigate } from "@tanstack/react-router"
import { useCallback, useState } from "react"
import { openOverlay } from "@/commands"
import type { ProjectData } from "@/features/projects"
import { IssueList } from "./IssueList"
import { IssuePeek } from "./IssuePeek"
import { issueKey } from "./issue-format"
import { useWorkspacePeople } from "./issue-people"
import { type IssueChange, useProjectIssues } from "./issues-data"

export type ProjectIssuesProps = { workspace: string; project: ProjectData }

export function ProjectIssues({ workspace, project }: ProjectIssuesProps) {
    const navigate = useNavigate()
    const { issues, statuses, isLoading, error, updateIssue } = useProjectIssues(workspace, project.project_id)
    const { people, assignable } = useWorkspacePeople(workspace)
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

    return (
        <>
            <IssueList
                workspace={workspace}
                projectKey={project.key}
                issues={issues}
                statuses={statuses}
                people={people}
                assignable={assignable}
                isLoading={isLoading}
                error={error?.message}
                onChange={onChange}
                onOpen={(issue) =>
                    navigate({ to: "/$workspace/issue/$key", params: { workspace, key: issueKey(project, issue) } })
                }
                onPeek={(issue) => setPeekedId(issue.issue_id)}
                onCreate={(statusId) => openOverlay("createIssue", { statusId })}
            />
            <IssuePeek
                workspace={workspace}
                project={project}
                issueId={peekedId}
                onClose={() => setPeekedId(undefined)}
            />
        </>
    )
}

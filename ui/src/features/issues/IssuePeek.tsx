import { EmptyState } from "@denrei/kit/components/app/chrome"
import { Sheet, SheetContent, SheetTitle } from "@denrei/kit/components/ui/sheet"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { toast } from "@denrei/kit/components/ui/toast"
import { useNavigate } from "@tanstack/react-router"
import { SearchX } from "lucide-react"
import { useCallback, useState } from "react"
import type { ProjectData } from "@/features/projects"
import type { EpicData } from "./epics-data"
import { IssuePeekBody } from "./IssuePeekBody"
import { issueKey } from "./issue-format"
import { useWorkspacePeople } from "./issue-people"
import { useReferenceChips } from "./issue-references"
import { type IssueChange, useProjectIssues } from "./issues-data"
import { useWorkspaceLabels } from "./labels-data"
import { useIssueRemoval } from "./use-issue-removal"

export type IssuePeekProps = {
    workspace: string
    project: ProjectData
    issueId: string | undefined
    epics: readonly EpicData[]
    onClose: () => void
}

export function IssuePeek({ workspace, project, issueId, epics, onClose }: IssuePeekProps) {
    const navigate = useNavigate()
    const { issues, statuses, isLoading, updateIssue, deleteIssue, restoreIssue } = useProjectIssues(
        workspace,
        project.project_id,
    )
    const { people, assignable, agents } = useWorkspacePeople(workspace)
    const labels = useWorkspaceLabels(workspace)
    const { renderLinkedReference } = useReferenceChips(workspace, project, issues, statuses, people)
    const [shownIssueId, setShownIssueId] = useState(issueId)
    if (issueId && issueId !== shownIssueId) setShownIssueId(issueId)
    const { remove } = useIssueRemoval({ deleteIssue, restoreIssue })
    const issue = issues.find((candidate) => candidate.issue_id === shownIssueId)
    const onChange = useCallback(
        (change: IssueChange) => {
            if (!issueId) return
            updateIssue(issueId, change).catch((error) =>
                toast.add({
                    title: error instanceof Error ? error.message : "Could not save the change",
                    type: "error",
                }),
            )
        },
        [issueId, updateIssue],
    )

    return (
        <Sheet modal={false} open={issueId !== undefined} onOpenChange={(next) => !next && onClose()}>
            <SheetContent
                side="right"
                showCloseButton={false}
                className="max-w-full gap-0 border-line-primary border-l bg-panel p-0 text-fg-secondary shadow-high data-[side=right]:w-full data-[side=right]:sm:max-w-full data-[side=right]:md:w-[600px] data-[side=right]:md:max-w-[600px]"
            >
                {issue ? (
                    <IssuePeekBody
                        workspace={workspace}
                        projectKey={project.key}
                        issueKey={issueKey(project, issue)}
                        issue={issue}
                        epics={epics}
                        statuses={statuses}
                        people={people}
                        assignable={assignable}
                        agents={agents}
                        labels={labels}
                        onChange={onChange}
                        renderReference={renderLinkedReference}
                        onDelete={() => {
                            onClose()
                            remove(issue.issue_id, issueKey(project, issue))
                        }}
                        onExpand={() => {
                            onClose()
                            navigate({
                                to: "/$workspace/issue/$key",
                                params: { workspace, key: issueKey(project, issue) },
                            })
                        }}
                    />
                ) : (
                    <>
                        <SheetTitle className="sr-only">Issue</SheetTitle>
                        {isLoading ? (
                            <Skeleton role="status" aria-label="Loading issue" className="m-6 h-8 w-2/3" />
                        ) : (
                            <EmptyState icon={<SearchX />} title="Issue not found" />
                        )}
                    </>
                )}
            </SheetContent>
        </Sheet>
    )
}

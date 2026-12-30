import { EmptyState } from "@denrei/kit/components/app/chrome"
import { Button } from "@denrei/kit/components/ui/button"
import { Sheet, SheetClose, SheetContent, SheetTitle } from "@denrei/kit/components/ui/sheet"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { useNavigate } from "@tanstack/react-router"
import { SearchX, X } from "lucide-react"
import { Suspense, useCallback, useState } from "react"
import type { AppView } from "@/features/apps"
import type { ProjectData } from "@/features/projects"
import { LateFixDialog } from "@/features/releases/LateFixDialog"
import type { ReleaseView } from "@/features/releases/releases-data"
import { lazyPart } from "@/lib/lazy-part"
import type { EpicData } from "./epics-data"
import { issueKey, reportIssueError } from "./issue-format"
import { useWorkspacePeople } from "./issue-people"
import { useReferenceChips } from "./issue-references"
import { type IssueChange, useProjectIssues } from "./issues-data"
import { useWorkspaceLabels } from "./labels-data"
import { useIssueRemoval } from "./use-issue-removal"
import { useReleaseChange } from "./use-release-change"

const IssuePeekBody = lazyPart(() => import("./IssuePeekBody"), "IssuePeekBody")

export type IssuePeekProps = {
    workspace: string
    project: ProjectData
    releaseId?: string
    issueId: string | undefined
    epics: readonly EpicData[]
    releases: readonly ReleaseView[]
    apps: readonly AppView[]
    reloadRelease: (release_id: string) => Promise<ReleaseView | undefined>
    onClose: () => void
}

export function IssuePeek({
    workspace,
    project,
    releaseId,
    issueId,
    epics,
    releases,
    apps,
    reloadRelease,
    onClose,
}: IssuePeekProps) {
    const navigate = useNavigate()
    const { issues, statuses, isLoading, updateIssue, deleteIssue, restoreIssue } = useProjectIssues(
        workspace,
        project.project_id,
        releaseId,
    )
    const { issues: referableIssues } = useProjectIssues(workspace, project.project_id)
    const { people, assignable, agents } = useWorkspacePeople(workspace)
    const labels = useWorkspaceLabels(workspace)
    const { renderLinkedReference } = useReferenceChips(workspace, project, referableIssues, statuses, people)
    const [shownIssueId, setShownIssueId] = useState(issueId)
    if (issueId && issueId !== shownIssueId) setShownIssueId(issueId)
    const { remove } = useIssueRemoval({ deleteIssue, restoreIssue })
    const issue = issues.find((candidate) => candidate.issue_id === shownIssueId)
    const { save, lateFix } = useReleaseChange({
        releases,
        reloadRelease,
        projectKey: project.key,
        issues,
        otherIssues: referableIssues,
        statuses,
    })
    const onChange = useCallback(
        (change: IssueChange) => {
            if (!issueId) return
            save(change, (next) => updateIssue(issueId, next), issueId).catch((error) => reportIssueError(error))
        },
        [issueId, updateIssue, save],
    )

    return (
        <Sheet modal={false} open={issueId !== undefined} onOpenChange={(next) => !next && onClose()}>
            <SheetContent
                side="right"
                showCloseButton={false}
                className="max-w-full gap-0 border-line-primary border-l bg-panel p-0 text-fg-secondary shadow-high data-[side=right]:w-full data-[side=right]:sm:max-w-full data-[side=right]:md:w-[600px] data-[side=right]:md:max-w-[600px]"
            >
                {issue ? (
                    <Suspense
                        fallback={<Skeleton role="status" aria-label="Loading issue" className="m-6 h-8 w-2/3" />}
                    >
                        <IssuePeekBody
                            key={issue.issue_id}
                            workspace={workspace}
                            projectKey={project.key}
                            issueKey={issueKey(project, issue)}
                            issue={issue}
                            epics={epics}
                            releases={releases}
                            apps={apps}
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
                    </Suspense>
                ) : (
                    <>
                        <SheetTitle className="sr-only">Issue</SheetTitle>
                        <div className="flex justify-end p-2">
                            <SheetClose render={<Button variant="ghost" size="icon-sm" aria-label="Close peek" />}>
                                <X />
                            </SheetClose>
                        </div>
                        {isLoading ? (
                            <Skeleton role="status" aria-label="Loading issue" className="m-6 h-8 w-2/3" />
                        ) : (
                            <EmptyState icon={<SearchX />} title="Issue not found" />
                        )}
                    </>
                )}
                {lateFix && <LateFixDialog {...lateFix} />}
            </SheetContent>
        </Sheet>
    )
}

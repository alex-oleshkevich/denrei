import { EmptyState, Toolbar } from "@denrei/kit/components/app/chrome"
import { ResponsiveTabs, type TabItem } from "@denrei/kit/components/app/responsive"
import { toast } from "@denrei/kit/components/ui/toast"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { useLocation, useNavigate, useSearch } from "@tanstack/react-router"
import { CircleDot } from "lucide-react"
import { memo, startTransition, useOptimistic, useState } from "react"
import { CommandButton } from "@/commands"
import { type IssuePageViewer, ProjectIssues } from "@/features/issues"
import { useEpicPages } from "@/features/pages"
import type { ProjectData } from "@/features/projects"
import { nextPaint } from "@/lib/next-paint"
import { MANAGER_ROLES } from "@/lib/roles"
import { EpicActivity, type EpicActivityProps } from "./EpicActivity"
import { useEpicFeed } from "./epic-feed-data"

type EpicTab = "issues" | "activity"

const EPIC_TAB_ITEMS: readonly TabItem<EpicTab>[] = [
    { value: "issues", label: "Issues" },
    { value: "activity", label: "Activity" },
]

export type EpicTabsProps = Omit<EpicFeedProps, "linkedCommentId" | "isShown">

/** Reads the tab from the URL itself, so a switch does not render the rest of the epic page. */
export const EpicTabs = memo(function EpicTabs({ workspace, project, epicId, ...feed }: EpicTabsProps) {
    const navigate = useNavigate()
    const search = useSearch({ from: "/$workspace/projects/$key/epics/$epic_id" })
    const linkedCommentId = useLocation({ select: ({ hash }) => /^comment-(.+)$/.exec(hash)?.[1] })
    // A link to a comment opens the tab that shows it.
    const tab = search.tab ?? (linkedCommentId ? "activity" : "issues")
    const [markedTab, markTab] = useOptimistic<EpicTab>(tab)
    // Once opened, the feed stays mounted behind the Issues tab, so unsent text survives a tab switch.
    const [isFeedOpened, setFeedOpened] = useState(false)
    if (tab === "activity" && !isFeedOpened) setFeedOpened(true)

    // The clicked tab is marked in the next frame; opening its content first would hold that back.
    const openTab = (next: EpicTab) => {
        if (next === markedTab) return
        startTransition(async () => {
            markTab(next)
            await nextPaint()
            await navigate({
                to: ".",
                search: next === "activity" ? { tab: "activity" } : {},
                replace: true,
                resetScroll: false,
            })
        })
    }

    return (
        <>
            <div className="-mx-4 mt-4">
                <Toolbar
                    left={
                        <ResponsiveTabs
                            items={EPIC_TAB_ITEMS}
                            value={markedTab}
                            onChange={openTab}
                            aria-label="Epic sections"
                        />
                    }
                />
            </div>
            {isFeedOpened && (
                <div hidden={tab !== "activity"}>
                    <EpicFeed
                        {...feed}
                        workspace={workspace}
                        project={project}
                        epicId={epicId}
                        linkedCommentId={linkedCommentId}
                        isShown={tab === "activity"}
                    />
                </div>
            )}
            {tab === "issues" && <EpicIssues workspace={workspace} project={project} epicId={epicId} />}
        </>
    )
})

type EpicIssuesProps = { workspace: string; project: ProjectData; epicId: string }

const EpicIssues = memo(function EpicIssues({ workspace, project, epicId }: EpicIssuesProps) {
    const isMobile = useIsMobile()

    return (
        <div className="mt-2 flex max-h-[70vh] min-h-0 flex-col max-md:-mx-4">
            <ProjectIssues
                key={project.project_id}
                workspace={workspace}
                project={project}
                epicId={epicId}
                empty={
                    <EmptyState
                        icon={<CircleDot />}
                        title="No issues in this epic"
                        description="Add issues to plan the work of this epic."
                        action={
                            <div className="flex flex-wrap justify-center gap-2">
                                <CommandButton commandId="new-issue" variant="outline">
                                    New issue
                                </CommandButton>
                                {isMobile && (
                                    <CommandButton commandId="epic-add-issues" variant="outline">
                                        Add issues
                                    </CommandButton>
                                )}
                            </div>
                        }
                    />
                }
            />
        </div>
    )
})

type EpicFeedProps = Pick<EpicActivityProps, "people" | "renderReference" | "linkedCommentId"> &
    EpicIssuesProps & { viewer: IssuePageViewer; isShown: boolean }

const EpicFeed = memo(function EpicFeed({ workspace, project, epicId, viewer, isShown, ...props }: EpicFeedProps) {
    const { project_id } = project
    const { comments, activity, isLoading, hasError, retry, post, remove } = useEpicFeed(
        workspace,
        project_id,
        epicId,
        isShown,
    )
    const { pages } = useEpicPages(workspace, project_id, epicId, isShown)

    return (
        <EpicActivity
            {...props}
            comments={comments}
            activity={activity}
            pages={pages ?? []}
            isLoading={isLoading}
            hasError={hasError}
            onRetry={retry}
            currentUserId={viewer.user_id}
            canManage={MANAGER_ROLES.includes(viewer.role)}
            onPost={post}
            onDelete={(commentId) =>
                remove(commentId).catch((failure) =>
                    toast.add({
                        title: failure instanceof Error ? failure.message : "Could not delete the comment",
                        type: "error",
                    }),
                )
            }
        />
    )
})

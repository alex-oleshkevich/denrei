import { EmptyState } from "@denrei/kit/components/app/chrome"
import { CollapsibleLabel, SplitView } from "@denrei/kit/components/app/responsive"
import { ErrorState, NotFoundState } from "@denrei/kit/components/app/route-states"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { Button } from "@denrei/kit/components/ui/button"
import { toast } from "@denrei/kit/components/ui/toast"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { formatShortDay } from "@denrei/kit/lib/dates"
import { Link, useLocation, useNavigate } from "@tanstack/react-router"
import { CircleDot, ListPlus, Plus, Rocket } from "lucide-react"
import { type ReactElement, type ReactNode, useCallback, useContext, useState } from "react"
import { CommandButton, commandActions, commandIdsOf, usePageCommandContext } from "@/commands"
import { useProjectApps } from "@/features/apps"
import {
    ProjectIssues,
    StatusIcon,
    useComments,
    useProjectIssues,
    useReferenceChips,
    useReferenceSources,
    useWorkspacePeople,
} from "@/features/issues"
import { AddIssuesPicker } from "@/features/issues/AddIssuesPicker"
import { reportIssueError } from "@/features/issues/issue-format"
import { CLOSED_CATEGORIES } from "@/features/issues/issues-data"
import { TrackerNavigation } from "@/features/issues/tracker-navigation"
import { useReleaseChange } from "@/features/issues/use-release-change"
import { type ProjectData, useWorkspaceProjects } from "@/features/projects"
import { DetailLoading } from "@/layouts/DetailLoading"
import { ShellHeader } from "@/layouts/PanelLayout"
import { ApiError } from "@/lib/api"
import { MANAGER_ROLES } from "@/lib/roles"
import { useFileTransfer } from "@/lib/uploads"
import { LateFixDialog } from "./LateFixDialog"
import { ReleaseApps } from "./ReleaseApps"
import { ReleaseFeed, type ReleaseFeedProps } from "./ReleaseFeed"
import { ReleaseMain } from "./ReleaseMain"
import { ReleaseProperties } from "./ReleaseProperties"
import { isOpenRelease, releaseDate, releaseLabel } from "./release-parts"
import {
    type ReleaseActivity,
    type ReleaseChange,
    useProjectReleases,
    useRelease,
    useReleaseActivity,
} from "./releases-data"
import { useReleaseCommands } from "./use-release-commands"

const RELEASE_COMMAND_IDS = commandIdsOf("release")
const PAGE_COMMAND_IDS = ["new-issue", ...RELEASE_COMMAND_IDS]
const NOT_FOUND = 404
const NO_ACTIVITY: ReleaseActivity[] = []

type ReleasePageViewer = { user_id: string; role: string }

export type ReleasePageProps = {
    workspace: string
    projectKey: string
    release_id: string
    viewer: ReleasePageViewer
}

export function ReleasePage({ workspace, projectKey, release_id, viewer }: ReleasePageProps) {
    const { projects, isLoading } = useWorkspaceProjects(workspace)
    const project = projects.find((candidate) => candidate.key === projectKey)

    if (project)
        return (
            <ProjectReleasePage
                key={release_id}
                workspace={workspace}
                project={project}
                release_id={release_id}
                viewer={viewer}
            />
        )
    if (isLoading) return <DetailLoading label="Loading release" />
    return <ReleaseNotFound workspace={workspace} />
}

function ReleaseNotFound({ workspace }: { workspace: string }) {
    return (
        <>
            <ShellHeader crumbs={[{ label: "Release not found" }]} />
            <NotFoundState line="Release not found" home={<Link to="/$workspace/" params={{ workspace }} />} />
        </>
    )
}

type ProjectReleasePageProps = {
    workspace: string
    project: ProjectData
    release_id: string
    viewer: ReleasePageViewer
}

function ProjectReleasePage({ workspace, project, release_id, viewer }: ProjectReleasePageProps) {
    const navigate = useNavigate()
    const tracker = useContext(TrackerNavigation)
    const isMobile = useIsMobile()
    const [isPickerOpen, setPickerOpen] = useState(false)
    const { detail, error, retry } = useRelease(workspace, project.project_id, release_id)
    const projectReleases = useProjectReleases(workspace, project.project_id)
    const { releases, reloadRelease } = projectReleases
    const projectIssues = useProjectIssues(workspace, project.project_id)
    const { issues, statuses, updateIssue } = projectIssues
    const { save, lateFix } = useReleaseChange({ releases, reloadRelease, projectKey: project.key, issues, statuses })
    const { isLoading: areAppsLoading } = useProjectApps(workspace, project.project_id)
    const leave = useCallback(
        () => void navigate({ to: "/$workspace/projects/$key/releases", params: { workspace, key: project.key } }),
        [navigate, workspace, project.key],
    )
    const { releaseCommands, statusPicker, dialogs } = useReleaseCommands(workspace, project, tracker?.close ?? leave)
    const canFill = detail?.release.deleted_at === null && isOpenRelease(detail.release)
    const pickerError = projectIssues.error ?? projectReleases.error
    const canPickIssues = canFill && !pickerError && !projectIssues.isLoading && !projectReleases.isLoading
    const commands = detail && {
        ...releaseCommands(detail.release),
        isSubject: true as const,
        issuePreset: canFill ? { release_id, project_id: project.project_id } : undefined,
        addIssues: canPickIssues ? () => setPickerOpen(true) : undefined,
    }
    usePageCommandContext({ release: commands })

    if (!detail || !commands) {
        if (error instanceof ApiError && error.status === NOT_FOUND) return <ReleaseNotFound workspace={workspace} />
        if (error)
            return (
                <>
                    <ShellHeader crumbs={[{ label: "Release" }]} />
                    <ErrorState
                        message={error.message}
                        onReload={retry}
                        home={<Link to="/$workspace/" params={{ workspace }} />}
                    />
                </>
            )
        return <DetailLoading label="Loading release" />
    }
    if (areAppsLoading) return <DetailLoading label="Loading release" />

    const releasesById = new Map(releases.map((release) => [release.release_id, release]))
    const closedStatusIds = new Set(
        statuses.filter((status) => CLOSED_CATEGORIES.includes(status.category)).map((status) => status.status_id),
    )
    const parentIds = new Map(issues.map((issue) => [issue.issue_id, issue.parent_id]))
    const openParentIds = new Set<string>()
    for (const issue of issues) {
        if (closedStatusIds.has(issue.status_id)) continue
        let parentId = issue.parent_id
        while (parentId && !openParentIds.has(parentId)) {
            openParentIds.add(parentId)
            parentId = parentIds.get(parentId) ?? null
        }
    }

    const pickIssue = async (issue_id: string, nextReleaseId: string | null) => {
        const next = nextReleaseId ? releasesById.get(nextReleaseId) : undefined
        const target =
            nextReleaseId === release_id || (next?.deleted_at === null && isOpenRelease(next)) ? nextReleaseId : null
        try {
            await save({ release_id: target }, (change) => updateIssue(issue_id, change), issue_id)
        } catch (failure) {
            reportIssueError(failure)
        }
    }

    return (
        <>
            <ShellHeader
                crumbs={[
                    {
                        id: project.key,
                        label: project.name,
                        render: (
                            <Link
                                to="/$workspace/projects/$key/$section"
                                params={{ workspace, key: project.key, section: "issues" }}
                            />
                        ),
                    },
                    {
                        id: "releases",
                        label: "Releases",
                        render: (
                            <Link to="/$workspace/projects/$key/releases" params={{ workspace, key: project.key }} />
                        ),
                    },
                    {
                        id: release_id,
                        label: (
                            <>
                                <span className="tabular">{detail.release.version}</span>
                                <span className="sr-only">{detail.release.name}</span>
                            </>
                        ),
                    },
                ]}
                phoneTitle="Releases"
                wideActions={
                    canFill &&
                    !pickerError && (
                        <AddIssuesPicker
                            projectKey={project.key}
                            field="release_id"
                            targetId={release_id}
                            issues={issues}
                            getGroupTitle={(id) => {
                                const release = releasesById.get(id)
                                return release && releaseLabel(release)
                            }}
                            canOffer={(issue) => {
                                // The server moves open sub-issues along, and a second pick cannot put them back.
                                if (issue.release_id === release_id && openParentIds.has(issue.issue_id)) return false
                                const release = issue.release_id ? releasesById.get(issue.release_id) : undefined
                                return !release || release.stage === "planning" || !closedStatusIds.has(issue.status_id)
                            }}
                            onChange={pickIssue}
                            open={isPickerOpen}
                            onOpenChange={(open) => {
                                if (open || !lateFix) setPickerOpen(open)
                            }}
                            align="end"
                        >
                            <Button variant="ghost" aria-label="Add issues" disabled={!canPickIssues}>
                                <ListPlus />
                                <CollapsibleLabel>Add issues</CollapsibleLabel>
                            </Button>
                        </AddIssuesPicker>
                    )
                }
                create={
                    canFill && (
                        <>
                            <CommandButton commandId="new-issue" variant="ghost">
                                <Plus />
                                <CollapsibleLabel>New issue</CollapsibleLabel>
                            </CommandButton>
                            <CommandButton commandId="release-ship" variant="ghost">
                                <Rocket />
                                <CollapsibleLabel>Release</CollapsibleLabel>
                            </CommandButton>
                        </>
                    )
                }
                actions={
                    <>
                        {canFill && pickerError && (
                            <Button
                                variant="ghost"
                                title={pickerError.message}
                                onClick={() => {
                                    projectIssues.retry()
                                    projectReleases.retry()
                                }}
                            >
                                Reload issues
                            </Button>
                        )}
                        <RowMenu
                            label="Release actions"
                            className="size-8"
                            getActions={() => commandActions(PAGE_COMMAND_IDS, { workspace, release: commands })}
                        />
                    </>
                }
            />
            <ReleaseBody
                workspace={workspace}
                project={project}
                detail={detail}
                projectIssues={projectIssues}
                empty={
                    <EmptyState
                        icon={<CircleDot />}
                        title="No issues in this release"
                        description={canFill && !isMobile ? "Use Add issues to put issues in this release." : undefined}
                        action={
                            canPickIssues &&
                            isMobile && (
                                <CommandButton commandId="release-add-issues" variant="outline">
                                    Add issues
                                </CommandButton>
                            )
                        }
                    />
                }
                viewer={viewer}
                wrapStatus={commands.isTrashed ? undefined : (trigger) => statusPicker(detail.release, trigger)}
                onRestore={commands.restore}
                onChangeApps={() => commands.openDialog("apps")}
            />
            {dialogs}
            {lateFix && <LateFixDialog {...lateFix} />}
        </>
    )
}

type ReleaseBodyProps = {
    workspace: string
    project: ProjectData
    detail: NonNullable<ReturnType<typeof useRelease>["detail"]>
    projectIssues: ReturnType<typeof useProjectIssues>
    empty: ReactNode
    viewer: ReleasePageViewer
    wrapStatus: ((trigger: ReactElement) => ReactNode) | undefined
    onRestore: () => void
    onChangeApps: () => void
}

function ReleaseBody({
    workspace,
    project,
    detail,
    projectIssues,
    empty,
    viewer,
    wrapStatus,
    onRestore,
    onChangeApps,
}: ReleaseBodyProps) {
    const { release, epics, issues } = detail
    const { release_id } = release
    const { project_id } = project
    const { releases, updateRelease, reloadRelease } = useProjectReleases(workspace, project_id)
    const { apps } = useProjectApps(workspace, project_id)
    const { people, assignable } = useWorkspacePeople(workspace)
    const { statuses } = projectIssues
    const references = useReferenceSources(workspace, project, undefined, projectIssues.issues, statuses, assignable)
    const { renderLinkedReference } = useReferenceChips(workspace, project, projectIssues.issues, statuses, people)
    const isTrashed = release.deleted_at !== null
    const categories = issues.map((issue) => statuses.find(({ status_id }) => status_id === issue.status_id)?.category)
    const date = releaseDate(release)

    const change = (next: ReleaseChange) =>
        updateRelease(release_id, next).catch((failure) => {
            toast.add({
                title: failure instanceof Error ? failure.message : "Could not save the change",
                type: "error",
            })
            throw failure
        })

    return (
        <SplitView
            asideLabel="Properties"
            asideFirstWhenStacked
            storageKey="denrei.release.properties"
            asideSummary={
                <>
                    <StatusIcon status={release.status} />
                    <span className="truncate">{release.status.name}</span>
                    {date && <span className="shrink-0">{formatShortDay(date.day)}</span>}
                </>
            }
            main={
                <ReleaseMain
                    key={release_id}
                    release={release}
                    reload={() => reloadRelease(release_id, { networkOnly: true })}
                    completed={categories.filter((category) => category === "completed").length}
                    counted={
                        categories.filter((category) => category !== "canceled" && category !== "duplicate").length
                    }
                    references={references}
                    renderReference={renderLinkedReference}
                    onChange={change}
                    onRestore={onRestore}
                >
                    {!isTrashed && (
                        <div className="mt-6 flex max-h-[70vh] min-h-0 flex-col max-md:-mx-4">
                            <ProjectIssues
                                workspace={workspace}
                                project={project}
                                releaseId={release_id}
                                otherIssues={projectIssues.issues}
                                empty={empty}
                            />
                        </div>
                    )}
                    <ReleaseDiscussion
                        workspace={workspace}
                        projectId={project_id}
                        releaseId={release_id}
                        viewer={viewer}
                        isReadOnly={isTrashed}
                        people={people}
                        releases={releases}
                        apps={apps}
                        references={references}
                        renderReference={renderLinkedReference}
                    />
                </ReleaseMain>
            }
            aside={
                <ReleaseProperties
                    release={release}
                    epics={epics.map((epic) => ({
                        ...epic,
                        link: (
                            <Link
                                to="/$workspace/projects/$key/epics/$epic_id"
                                params={{ workspace, key: project.key, epic_id: epic.epic_id }}
                            />
                        ),
                    }))}
                    wrapStatus={wrapStatus}
                    onTargetDateChange={(target_date) => void change({ target_date }).catch(() => {})}
                    onChangeApps={onChangeApps}
                >
                    {release.apps.length > 0 && (
                        <ReleaseApps
                            workspace={workspace}
                            project_id={project_id}
                            release={release}
                            disabled={isTrashed || release.stage === "canceled"}
                        />
                    )}
                </ReleaseProperties>
            }
        />
    )
}

type ReleaseDiscussionProps = Pick<
    ReleaseFeedProps,
    "isReadOnly" | "people" | "releases" | "apps" | "references" | "renderReference"
> & {
    workspace: string
    projectId: string
    releaseId: string
    viewer: ReleasePageViewer
}

function ReleaseDiscussion({ workspace, projectId, releaseId, viewer, ...props }: ReleaseDiscussionProps) {
    const { resolveFile, upload } = useFileTransfer(workspace)
    const path = `/api/workspaces/${encodeURIComponent(workspace)}/projects/${projectId}/releases/${releaseId}`
    const { comments, isLoading, hasError, retry, post, remove, react } = useComments(
        workspace,
        path,
        "release_id",
        releaseId,
    )
    const activity = useReleaseActivity(workspace, projectId, releaseId)
    const linkedCommentId = useLocation({ select: ({ hash }) => /^comment-(.+)$/.exec(hash)?.[1] })
    const report = (failure: unknown) =>
        toast.add({ title: failure instanceof Error ? failure.message : "Could not save the change", type: "error" })

    return (
        <ReleaseFeed
            {...props}
            linkedCommentId={linkedCommentId}
            comments={comments}
            activity={activity.data ?? NO_ACTIVITY}
            linkTo={(key) => <Link to="/$workspace/issue/$key" params={{ workspace, key }} />}
            isLoading={isLoading || activity.isLoading}
            hasError={hasError || activity.isError}
            onRetry={() => {
                retry()
                void activity.refetch()
            }}
            currentUserId={viewer.user_id}
            canManage={MANAGER_ROLES.includes(viewer.role)}
            resolveFile={resolveFile}
            upload={upload}
            onPost={post}
            onDelete={(commentId) => remove(commentId).catch(report)}
            onReact={(commentId, emoji, isReacting) => react(commentId, emoji, isReacting).catch(report)}
        />
    )
}

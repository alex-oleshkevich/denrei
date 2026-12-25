import { EmptyState } from "@denrei/kit/components/app/chrome"
import { CollapsibleLabel, SplitView } from "@denrei/kit/components/app/responsive"
import { ErrorState, NotFoundState } from "@denrei/kit/components/app/route-states"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { Button } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { toast } from "@denrei/kit/components/ui/toast"
import { formatShortDay } from "@denrei/kit/lib/dates"
import { Link, useNavigate } from "@tanstack/react-router"
import { CircleDot, Rocket } from "lucide-react"
import { type ReactElement, type ReactNode, useCallback } from "react"
import { commandActions, commandIdsOf, usePageCommandContext } from "@/commands"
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
import { type ProjectData, useWorkspaceProjects } from "@/features/projects"
import { ShellHeader } from "@/layouts/PanelLayout"
import { ApiError } from "@/lib/api"
import { MANAGER_ROLES } from "@/lib/roles"
import { useFileTransfer } from "@/lib/uploads"
import { ReleaseApps } from "./ReleaseApps"
import { ReleaseEpics } from "./ReleaseEpics"
import { ReleaseFeed, type ReleaseFeedProps } from "./ReleaseFeed"
import { ReleaseMain } from "./ReleaseMain"
import { ReleaseProperties } from "./ReleaseProperties"
import { isOpenRelease, releaseDate } from "./release-parts"
import { toIssueRef } from "./release-refs"
import {
    type ReleaseActivity,
    type ReleaseChange,
    useProjectReleases,
    useRelease,
    useReleaseActivity,
} from "./releases-data"
import { useReleaseCommands } from "./use-release-commands"

const RELEASE_COMMAND_IDS = commandIdsOf("release")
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
    if (isLoading) return <ReleaseLoading />
    return <ReleaseNotFound workspace={workspace} />
}

function ReleaseLoading() {
    return (
        <>
            <ShellHeader crumbs={[{ label: <Skeleton className="h-4 w-40" /> }]} />
            <div role="status" aria-label="Loading release" className="doc-column flex flex-col gap-3 pt-8">
                <Skeleton className="h-8 w-2/3" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-1/2" />
            </div>
        </>
    )
}

function ReleaseNotFound({ workspace }: { workspace: string }) {
    return (
        <>
            <ShellHeader crumbs={[{ label: "Release not found" }]} />
            <NotFoundState line="Release not found" home={<Link to="/$workspace/inbox" params={{ workspace }} />} />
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
    const { detail, error, retry } = useRelease(workspace, project.project_id, release_id)
    const { isLoading: areAppsLoading } = useProjectApps(workspace, project.project_id)
    const leave = useCallback(
        () => void navigate({ to: "/$workspace/projects/$key/releases", params: { workspace, key: project.key } }),
        [navigate, workspace, project.key],
    )
    const { releaseCommands, statusPicker, dialogs } = useReleaseCommands(workspace, project, leave)
    const commands = detail && { ...releaseCommands(detail.release), isSubject: true as const }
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
                        home={<Link to="/$workspace/inbox" params={{ workspace }} />}
                    />
                </>
            )
        return <ReleaseLoading />
    }
    if (areAppsLoading) return <ReleaseLoading />

    const canShip = !commands.isTrashed && isOpenRelease(commands)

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
                actions={
                    <>
                        {canShip && (
                            <Button variant="ghost" onClick={() => commands.openDialog("ship")}>
                                <Rocket />
                                <CollapsibleLabel>Release</CollapsibleLabel>
                            </Button>
                        )}
                        <RowMenu
                            label="Release actions"
                            className="size-8"
                            getActions={() => commandActions(RELEASE_COMMAND_IDS, { workspace, release: commands })}
                        />
                    </>
                }
            />
            <ReleaseBody
                workspace={workspace}
                project={project}
                detail={detail}
                viewer={viewer}
                wrapStatus={commands.isTrashed ? undefined : (trigger) => statusPicker(detail.release, trigger)}
                onRestore={commands.restore}
                onChangeApps={() => commands.openDialog("apps")}
            />
            {dialogs}
        </>
    )
}

type ReleaseBodyProps = {
    workspace: string
    project: ProjectData
    detail: NonNullable<ReturnType<typeof useRelease>["detail"]>
    viewer: ReleasePageViewer
    wrapStatus: ((trigger: ReactElement) => ReactNode) | undefined
    onRestore: () => void
    onChangeApps: () => void
}

function ReleaseBody({ workspace, project, detail, viewer, wrapStatus, onRestore, onChangeApps }: ReleaseBodyProps) {
    const { release, epics, issues } = detail
    const { release_id } = release
    const { project_id } = project
    const { releases, updateRelease } = useProjectReleases(workspace, project_id)
    const { apps } = useProjectApps(workspace, project_id)
    const { people, assignable } = useWorkspacePeople(workspace)
    const projectIssues = useProjectIssues(workspace, project_id)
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
                    release={release}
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
                        <>
                            <div className="mt-6 flex max-h-[70vh] min-h-0 flex-col">
                                <ProjectIssues
                                    workspace={workspace}
                                    project={project}
                                    releaseId={release_id}
                                    empty={
                                        <EmptyState
                                            icon={<CircleDot />}
                                            title="No issues in this release"
                                            description="Set an issue's release to plan it here."
                                        />
                                    }
                                />
                            </div>
                            <div className="mt-6">
                                <ReleaseEpics
                                    epics={epics.map((epic) => ({
                                        ...epic,
                                        outside_open_issues: epic.outside_open_issues.map((issue) =>
                                            toIssueRef(workspace, issue),
                                        ),
                                        link: (
                                            <Link
                                                to="/$workspace/projects/$key/epics/$epic_id"
                                                params={{ workspace, key: project.key, epic_id: epic.epic_id }}
                                            />
                                        ),
                                    }))}
                                />
                            </div>
                        </>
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
    const report = (failure: unknown) =>
        toast.add({ title: failure instanceof Error ? failure.message : "Could not save the change", type: "error" })

    return (
        <ReleaseFeed
            {...props}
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

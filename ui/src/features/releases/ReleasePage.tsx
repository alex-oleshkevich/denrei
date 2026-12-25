import { DocumentEditor } from "@denrei/editor"
import { CollapsibleSection } from "@denrei/kit/components/app/collapsible-section"
import { CollapsibleLabel } from "@denrei/kit/components/app/responsive"
import { ErrorState, NotFoundState } from "@denrei/kit/components/app/route-states"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { Button } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { toast } from "@denrei/kit/components/ui/toast"
import { Link, useNavigate } from "@tanstack/react-router"
import { Rocket, Trash2 } from "lucide-react"
import { useCallback } from "react"
import { commandActions, commandIdsOf, usePageCommandContext } from "@/commands"
import { useProjectApps } from "@/features/apps"
import { useProjectIssues, useReferenceChips, useReferenceSources, useWorkspacePeople } from "@/features/issues"
import { type ProjectData, useWorkspaceProjects } from "@/features/projects"
import { ShellHeader } from "@/layouts/PanelLayout"
import { ApiError } from "@/lib/api"
import { compactAgo } from "@/lib/dates"
import { ReleaseActivityFeed } from "./ReleaseActivityFeed"
import { ReleaseApps } from "./ReleaseApps"
import { ReleaseEpics } from "./ReleaseEpics"
import { ReleaseHeader, type ReleaseHeaderProps } from "./ReleaseHeader"
import { ReleaseIssues } from "./ReleaseIssues"
import { ReleaseReadiness } from "./ReleaseReadiness"
import { isOpenRelease } from "./release-parts"
import { toIssueRef, toReadinessReason } from "./release-refs"
import { type ReleaseChange, useProjectReleases, useRelease, useReleaseActivity } from "./releases-data"
import { useReleaseCommands } from "./use-release-commands"

const RELEASE_COMMAND_IDS = commandIdsOf("release")
const NOT_FOUND = 404

export type ReleasePageProps = { workspace: string; projectKey: string; release_id: string }

export function ReleasePage({ workspace, projectKey, release_id }: ReleasePageProps) {
    const { projects, isLoading } = useWorkspaceProjects(workspace)
    const project = projects.find((candidate) => candidate.key === projectKey)

    if (project)
        return <ProjectReleasePage key={release_id} workspace={workspace} project={project} release_id={release_id} />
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

type ProjectReleasePageProps = { workspace: string; project: ProjectData; release_id: string }

function ProjectReleasePage({ workspace, project, release_id }: ProjectReleasePageProps) {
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
                wrapStatus={commands.isTrashed ? undefined : (trigger) => statusPicker(detail.release, trigger)}
                onRestore={commands.restore}
            />
            {dialogs}
        </>
    )
}

type ReleaseBodyProps = {
    workspace: string
    project: ProjectData
    detail: NonNullable<ReturnType<typeof useRelease>["detail"]>
    wrapStatus: ReleaseHeaderProps["wrapStatus"]
    onRestore: () => void
}

function ReleaseBody({ workspace, project, detail, wrapStatus, onRestore }: ReleaseBodyProps) {
    const { release, readiness, epics, issues } = detail
    const { release_id } = release
    const { project_id } = project
    const { updateRelease } = useProjectReleases(workspace, project_id)
    const { apps } = useProjectApps(workspace, project_id)
    const { people, assignable } = useWorkspacePeople(workspace)
    const projectIssues = useProjectIssues(workspace, project_id)
    const { statuses } = projectIssues
    const references = useReferenceSources(workspace, project, undefined, projectIssues.issues, statuses, assignable)
    const { renderLinkedReference } = useReferenceChips(workspace, project, projectIssues.issues, statuses, people)
    const activity = useReleaseActivity(workspace, project_id, release_id)
    const isTrashed = release.deleted_at !== null

    const change = (next: ReleaseChange) =>
        updateRelease(release_id, next).catch((failure) => {
            toast.add({
                title: failure instanceof Error ? failure.message : "Could not save the change",
                type: "error",
            })
            throw failure
        })

    const editor = (field: "notes" | "release_notes", label: string, placeholder: string) => (
        <CollapsibleSection title={label} storageKey={`release-section:${field}`}>
            <DocumentEditor
                key={`${release_id}:${field}`}
                value={release[field]}
                onCommit={(value) => change({ [field]: value })}
                editable={!isTrashed}
                aria-label={label}
                placeholder={placeholder}
                references={references}
                renderReference={renderLinkedReference}
            />
        </CollapsibleSection>
    )

    return (
        <div className="@container/main min-h-0 flex-1 overflow-auto">
            <article className="doc-column flex flex-col gap-3 pt-8 pb-12">
                <ReleaseHeader release={release} wrapStatus={wrapStatus} />
                {isTrashed && (
                    <div className="flex flex-wrap items-center gap-3 rounded-lg bg-band p-3 text-fg-secondary text-ui">
                        <Trash2 aria-hidden className="size-3.5 shrink-0 text-fg-tertiary" />
                        <p className="min-w-0 flex-1">This release is in the trash.</p>
                        <Button variant="outline" onClick={onRestore}>
                            Restore
                        </Button>
                    </div>
                )}
                <div className="mt-3 flex flex-col">
                    {editor("notes", "Notes", "Add the goal and plan for the team…")}
                    {editor("release_notes", "Release notes", "Describe what ships, for users…")}
                    {readiness && (
                        <ReleaseReadiness
                            reasons={readiness.reasons.map((reason) => toReadinessReason(workspace, reason))}
                            passed_target_date={readiness.is_target_date_past ? release.target_date : null}
                        />
                    )}
                    <ReleaseApps
                        apps={release.apps.flatMap(({ app_id, version }) => {
                            const app = apps.find((candidate) => candidate.app_id === app_id)
                            return app ? [{ app_id, version, name: app.name, live_version: app.live_version }] : []
                        })}
                    />
                    {!isTrashed && (
                        <>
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
                            <CollapsibleSection title="Issues" storageKey="release-section:issues">
                                <div className="flex max-h-[70vh] min-h-0 flex-col">
                                    <ReleaseIssues
                                        apps={apps}
                                        issues={issues.map((issue) => ({
                                            ...toIssueRef(workspace, issue),
                                            type: issue.type,
                                            status: statuses.find((status) => status.status_id === issue.status_id),
                                            priority: issue.priority,
                                            assignee: people.find((person) => person.id === issue.assignee_id),
                                            updated: compactAgo(issue.updated_at),
                                            app_ids: issue.app_ids,
                                        }))}
                                    />
                                </div>
                            </CollapsibleSection>
                        </>
                    )}
                </div>
                <ReleaseActivityFeed
                    activity={activity.data ?? []}
                    people={people}
                    isLoading={activity.isLoading}
                    error={activity.error?.message}
                    onRetry={() => void activity.refetch()}
                />
            </article>
        </div>
    )
}

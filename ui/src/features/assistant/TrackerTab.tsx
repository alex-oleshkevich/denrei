import { EmptyState } from "@denrei/kit/components/app/chrome"
import { RemovableChips } from "@denrei/kit/components/app/removable-chips"
import { useRouteContext, useRouter } from "@tanstack/react-router"
import { CircleAlert, ListFilter } from "lucide-react"
import { lazy, type MouseEvent, useLayoutEffect, useState } from "react"
import { CommandButton } from "@/commands"
import { useProjectApps } from "@/features/apps"
import { useProjectEpics } from "@/features/issues/epics-data"
import { IssueListError, IssueListLoading } from "@/features/issues/IssueList"
import { IssueToolbar } from "@/features/issues/IssueToolbar"
import { issueKey } from "@/features/issues/issue-format"
import { useWorkspacePeople } from "@/features/issues/issue-people"
import { useProjectIssues, useTrackerIssues } from "@/features/issues/issues-data"
import { projectLabels, useWorkspaceLabels } from "@/features/issues/labels-data"
import { ProjectIssues } from "@/features/issues/ProjectIssues"
import { TrackerNavigation } from "@/features/issues/tracker-navigation"
import { TrashedIssues } from "@/features/issues/TrashedIssues"
import type { IssueViewSearch } from "@/features/issues/view-search"
import { type ProjectData, useWorkspaceProjects } from "@/features/projects"
import { releaseLabel } from "@/features/releases/release-parts"
import { useProjectReleases } from "@/features/releases/releases-data"
import type { TrackerView } from "@/features/sessions/sessions-data"
import { PanelLayout } from "@/layouts/PanelLayout"

const Issue = lazy(() =>
    import("@/features/issues/IssuePage").then(({ ProjectIssuePage }) => ({ default: ProjectIssuePage })),
)
const Epic = lazy(() => import("@/features/epics/EpicPage").then(({ EpicPage }) => ({ default: EpicPage })))
const Release = lazy(() =>
    import("@/features/releases/ReleasePage").then(({ ReleasePage }) => ({ default: ReleasePage })),
)

const unavailable = (
    <EmptyState
        icon={<CircleAlert />}
        title="This view is unavailable."
        action={<CommandButton commandId="work-close">Close tab</CommandButton>}
    />
)

type TrackerTabProps = {
    workspace: string
    tabId: string
    view: TrackerView
    open: (view: TrackerView) => void
    close: () => void
    rename: (id: string, title: string) => void
}

export default function TrackerTab(props: TrackerTabProps) {
    const { projects, isLoading } = useWorkspaceProjects(props.workspace)
    const { view, rename, tabId } = props
    const project = view.kind !== "unavailable" && projects.find((item) => item.project_id === view.project_id)
    useLayoutEffect(() => {
        if (!project) rename(tabId, isLoading ? "Loading…" : "Unavailable")
    }, [project, isLoading, tabId, rename])
    if (!project) return isLoading ? <IssueListLoading /> : unavailable
    return <ProjectTab {...props} project={project} />
}

type ProjectTabProps = TrackerTabProps & { project: ProjectData }

function ProjectTab({ workspace, project, view, open, close, tabId, rename }: ProjectTabProps) {
    const router = useRouter()
    const { user, workspace: membership } = useRouteContext({ from: "/$workspace" })
    const viewer = { user_id: user.user_id, role: membership.role }
    const { project_id } = project
    const issues = useProjectIssues(workspace, project_id)
    const epics = useProjectEpics(workspace, project_id)
    const releases = useProjectReleases(workspace, project_id)
    const list = view.kind === "issues" || view.kind === "kanban"
    const issueId = view.kind === "issue" ? view.issue_id : undefined
    const current = issueId && issues.allIssues.find((item) => item.issue_id === issueId)
    const focus = useTrackerIssues(workspace, project_id, {
        focusId: current || (issues.isLoading && !issues.allIssues.length) ? undefined : issueId,
    })
    const issue = current || focus.data?.find((item) => item.issue_id === issueId)
    const epic = view.kind === "epic" && epics.epics.find((item) => item.epic_id === view.epic_id)
    const release = view.kind === "release" && releases.releases.find((item) => item.release_id === view.release_id)
    const listTitle = view.kind === "kanban" ? "Kanban" : "Issues"
    const title = list
        ? listTitle
        : (issue && issueKey(project, issue)) || (epic && epic.title) || (release && releaseLabel(release))
    const loading = issues.isLoading || focus.isLoading || epics.isLoading || releases.isLoading
    const label = title || (loading ? "Loading…" : "Unavailable")
    useLayoutEffect(() => rename(tabId, label), [rename, tabId, label])

    const openIssue = (key: string, id?: string) => {
        const issue_id = id ?? issues.issues.find((item) => issueKey(project, item) === key)?.issue_id
        open(issue_id ? { kind: "issue", project_id, issue_id } : { kind: "unavailable" })
    }
    const openEpic = (epic_id: string) => open({ kind: "epic", project_id, epic_id })
    const followLink = (event: MouseEvent) => {
        if (event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.defaultPrevented)
            return
        const link = event.target instanceof Element && event.target.closest("a")
        if (!link || link.origin !== location.origin || link.target || link.hasAttribute("download")) return
        const [, params, route] = router.getMatchedRoutes(link.pathname)
        if (params.workspace !== workspace) return
        const { key, epic_id, release_id } = params
        if (route?.id === "/$workspace/issue/$key" && key) {
            if (link.hash.startsWith("#comment-") && issue && issueKey(project, issue) === key) return
            const { projectId, issueId } = link.dataset
            if (projectId && issueId) open({ kind: "issue", project_id: projectId, issue_id: issueId })
            else openIssue(key, issueId)
        } else if (key === project.key && epic_id) openEpic(epic_id)
        else if (key === project.key && release_id) open({ kind: "release", project_id, release_id })
        else if (key === project.key && params.section === "issues") open({ kind: "issues", project_id })
        else if (
            route?.id === "/$workspace/" ||
            route?.id === "/$workspace/projects/$key/epics/" ||
            route?.id === "/$workspace/projects/$key/releases/"
        ) {
            close()
        } else return
        event.preventDefault()
    }

    if (!title) return loading ? <IssueListLoading /> : unavailable
    return (
        <TrackerNavigation value={{ openIssue, openEpic, close }}>
            <div className="contents" onClickCapture={followLink}>
                {list ? (
                    <TrackerList workspace={workspace} project={project} view={view} />
                ) : (
                    <PanelLayout>
                        {issue && (
                            <Issue
                                workspace={workspace}
                                project={project}
                                number={issue.number}
                                viewer={viewer}
                                fallback={issue}
                            />
                        )}
                        {epic && <Epic workspace={workspace} projectKey={project.key} epic_id={epic.epic_id} />}
                        {release && (
                            <Release
                                workspace={workspace}
                                projectKey={project.key}
                                release_id={release.release_id}
                                viewer={viewer}
                            />
                        )}
                    </PanelLayout>
                )}
            </div>
        </TrackerNavigation>
    )
}

type TrackerListProps = {
    workspace: string
    project: ProjectData
    view: Extract<TrackerView, { kind: "issues" | "kanban" }>
}

function TrackerList({ workspace, project, view }: TrackerListProps) {
    const { project_id } = project
    const [search, setSearch] = useState<IssueViewSearch>({
        layout: view.kind === "kanban" ? "board" : "list",
        tab: "all",
    })
    const [epicId, setEpic] = useState(view.epic_id)
    const [blocked, setBlocked] = useState(!!view.blocked)
    const trash = search.tab === "trashed"
    const filters = trash ? {} : { epicId, blocked, focusId: view.focus_issue_id }
    const membership = useTrackerIssues(workspace, project_id, filters)
    const { epics, isLoading } = useProjectEpics(workspace, project_id)
    const epic = epics.find((item) => item.epic_id === epicId)
    const { assignable } = useWorkspacePeople(workspace)
    const labels = useWorkspaceLabels(workspace)
    const { releases } = useProjectReleases(workspace, project_id)
    const { apps } = useProjectApps(workspace, project_id)
    if (!trash && epicId && !epic) return isLoading ? <IssueListLoading /> : unavailable
    return (
        <>
            <IssueToolbar
                search={search}
                onSearchChange={setSearch}
                people={assignable}
                labels={projectLabels(labels, project_id)}
                releases={releases}
                apps={apps}
            />
            <RemovableChips
                aria-label="Issue filters"
                className="px-3 py-1"
                chips={trash ? [] : [
                    ...(epic ? [{ id: "epic", label: epic.title }] : []),
                    ...(blocked ? [{ id: "blocked", label: "Blocked" }] : []),
                ]}
                onRemove={(id) => id === "epic" ? setEpic(undefined) : setBlocked(false)}
            />
            {membership.isLoading ? (
                <IssueListLoading />
            ) : membership.isError ? (
                <IssueListError message="Could not load issues" onRetry={() => void membership.refetch()} />
            ) : trash ? (
                <TrashedIssues workspace={workspace} project={project} search={search} />
            ) : (
                <ProjectIssues
                    workspace={workspace}
                    project={project}
                    search={search}
                    epicId={epicId}
                    filtered={membership.data}
                    focus={view}
                    empty={<EmptyState icon={<ListFilter />} title="No issues match these filters." />}
                />
            )}
        </>
    )
}

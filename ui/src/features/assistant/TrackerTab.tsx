import { EmptyState } from "@denrei/kit/components/app/chrome"
import { RemovableChips } from "@denrei/kit/components/app/removable-chips"
import { skipToken, useQuery } from "@tanstack/react-query"
import { useRouteContext, useRouter } from "@tanstack/react-router"
import { CircleAlert, ListFilter } from "lucide-react"
import { createRef, lazy, type MouseEvent, useLayoutEffect, useMemo, useState } from "react"
import { CommandButton } from "@/commands"
import { useProjectApps } from "@/features/apps"
import { useProjectEpics } from "@/features/issues/epics-data"
import { IssueListLoading } from "@/features/issues/IssueList"
import { IssueToolbar } from "@/features/issues/IssueToolbar"
import { issueKey } from "@/features/issues/issue-format"
import { useWorkspacePeople } from "@/features/issues/issue-people"
import { useProjectIssues, useTrackerIssues } from "@/features/issues/issues-data"
import { projectLabels, useWorkspaceLabels } from "@/features/issues/labels-data"
import { ProjectIssues } from "@/features/issues/ProjectIssues"
import { TrashedIssues } from "@/features/issues/TrashedIssues"
import { TrackerNavigation } from "@/features/issues/tracker-navigation"
import type { IssueViewSearch } from "@/features/issues/view-search"
import { type ProjectData, useWorkspaceProjects } from "@/features/projects"
import { releaseLabel } from "@/features/releases/release-parts"
import { useProjectReleases } from "@/features/releases/releases-data"
import type { TrackerView } from "@/features/sessions/sessions-data"
import { PanelLayout } from "@/layouts/PanelLayout"
import { workspaceQueryKey } from "@/lib/live/sync"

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

export type TrackerTarget = TrackerView & { issueKey?: string }

type TrackerTabProps = {
    workspace: string
    tabId: string
    view: TrackerTarget
    open: (view: TrackerTarget) => void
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

// A scoped GET fills the shared collection when a target is older than its first page.
function useMissingTarget(
    workspace: string,
    projectId: string,
    kind: "epic" | "release" | "issue",
    id: string | undefined,
    reload: (id: string) => Promise<unknown>,
) {
    return useQuery({
        queryKey: workspaceQueryKey(workspace, "tracker-target", projectId, kind, id ?? ""),
        queryFn: id ? () => reload(id).then(() => null) : skipToken,
        retry: false,
    }).isFetching
}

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
    const missingKey = !current && !issues.isLoading && issueId ? view.issueKey : undefined
    const loadingIssue = useMissingTarget(workspace, project_id, "issue", missingKey, issues.loadIssueByKey)
    const focus = useTrackerIssues(workspace, project_id, {
        focusId: current || view.issueKey || (issues.isLoading && !issues.allIssues.length) ? undefined : issueId,
    })
    const issue = current || focus.data?.find((item) => item.issue_id === issueId)
    const epic = view.kind === "epic" ? epics.epics.find((item) => item.epic_id === view.epic_id) : undefined
    const release = view.kind === "release" && releases.releases.find((item) => item.release_id === view.release_id)
    const missingEpic = view.kind === "epic" && !epic && !epics.isLoading ? view.epic_id : undefined
    const missingRelease = view.kind === "release" && !release && !releases.isLoading ? view.release_id : undefined
    const loadingTarget = useMissingTarget(
        workspace,
        project_id,
        missingRelease ? "release" : "epic",
        missingRelease ?? missingEpic,
        missingRelease ? releases.reloadRelease : epics.reloadEpic,
    )
    const listTitle = view.kind === "kanban" ? "Kanban" : "Issues"
    const title = list
        ? listTitle
        : (issue && issueKey(project, issue)) || epic?.title || (release && releaseLabel(release))
    const loading =
        issues.isLoading || focus.isLoading || epics.isLoading || releases.isLoading || loadingIssue || loadingTarget
    const label = title || (loading ? "Loading…" : "Unavailable")
    useLayoutEffect(() => rename(tabId, label), [rename, tabId, label])

    const openIssue = (key: string, id?: string) => {
        const issue_id = id ?? issues.allIssues.find((item) => issueKey(project, item) === key)?.issue_id
        open(issue_id ? { kind: "issue", project_id, issue_id, issueKey: key } : { kind: "unavailable" })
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
            if (projectId && issueId) open({ kind: "issue", project_id: projectId, issue_id: issueId, issueKey: key })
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
    const focus = useMemo(
        () =>
            view.focus_issue_id ? { focus_issue_id: view.focus_issue_id, applied: createRef<boolean>() } : undefined,
        [view],
    )
    const defaults: IssueViewSearch = { layout: view.kind === "kanban" ? "board" : "list", tab: "all" }
    const [request, setRequest] = useState(view)
    const [search, setSearch] = useState(defaults)
    const [epicId, setEpic] = useState(view.epic_id)
    const [blocked, setBlocked] = useState(!!view.blocked)
    if (request !== view) {
        setRequest(view)
        setSearch(defaults)
        setEpic(view.epic_id)
        setBlocked(!!view.blocked)
    }

    const trash = search.tab === "trashed"
    const { epics, isLoading, reloadEpic } = useProjectEpics(workspace, project_id)
    const epic = epics.find((item) => item.epic_id === epicId)
    const missingEpic = trash || epic || isLoading ? undefined : epicId
    const loadingEpic = useMissingTarget(workspace, project_id, "epic", missingEpic, reloadEpic)
    const { assignable } = useWorkspacePeople(workspace)
    const labels = useWorkspaceLabels(workspace)
    const { releases } = useProjectReleases(workspace, project_id)
    const { apps } = useProjectApps(workspace, project_id)
    if (!trash && epicId && !epic) return isLoading || loadingEpic ? <IssueListLoading /> : unavailable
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
                chips={
                    trash
                        ? []
                        : [
                              ...(epic ? [{ id: "epic", label: epic.title }] : []),
                              ...(blocked ? [{ id: "blocked", label: "Blocked" }] : []),
                          ]
                }
                onRemove={(id) => (id === "epic" ? setEpic(undefined) : setBlocked(false))}
            />
            {trash ? (
                <TrashedIssues workspace={workspace} project={project} search={search} />
            ) : (
                <ProjectIssues
                    workspace={workspace}
                    project={project}
                    search={search}
                    epicId={epicId}
                    blocked={blocked}
                    focus={focus}
                    empty={<EmptyState icon={<ListFilter />} title="No issues match these filters." />}
                />
            )}
        </>
    )
}

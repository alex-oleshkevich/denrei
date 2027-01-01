import { EmptyState } from "@denrei/kit/components/app/chrome"
import { RemovableChips } from "@denrei/kit/components/app/removable-chips"
import { useRouteContext } from "@tanstack/react-router"
import { CircleAlert, ListFilter } from "lucide-react"
import { lazy, type RefObject, useContext, useLayoutEffect, useState } from "react"
import { CommandButton, CommandsEnabled } from "@/commands"
import { useProjectApps } from "@/features/apps"
import { useProjectEpics } from "@/features/issues/epics-data"
import { IssueListError, IssueListLoading } from "@/features/issues/IssueList"
import { IssueToolbar } from "@/features/issues/IssueToolbar"
import { issueKey } from "@/features/issues/issue-format"
import { useWorkspacePeople } from "@/features/issues/issue-people"
import { useBlockedIssues, useProjectIssues } from "@/features/issues/issues-data"
import { projectLabels, useWorkspaceLabels } from "@/features/issues/labels-data"
import { ProjectIssues } from "@/features/issues/ProjectIssues"
import { TrashedIssues } from "@/features/issues/TrashedIssues"
import type { IssueViewSearch } from "@/features/issues/view-search"
import { type ProjectData, useWorkspaceProjects } from "@/features/projects"
import { releaseLabel } from "@/features/releases/release-parts"
import { useProjectReleases } from "@/features/releases/releases-data"
import type { TrackerView } from "@/features/sessions/sessions-data"
import { PanelLayout } from "@/layouts/PanelLayout"

const Issue = lazy(() => import("@/features/issues/IssuePage").then(({ IssuePage }) => ({ default: IssuePage })))
const Epic = lazy(() => import("@/features/epics/EpicPage").then(({ EpicPage }) => ({ default: EpicPage })))
const Release = lazy(() => import("@/features/releases/ReleasePage").then(({ ReleasePage }) => ({ default: ReleasePage })))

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
    openIssue: RefObject<((key: string) => void) | null>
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

function ProjectTab({ workspace, project, view, open, openIssue, tabId, rename }: ProjectTabProps) {
    const active = useContext(CommandsEnabled)
    const { user, workspace: membership } = useRouteContext({ from: "/$workspace" })
    const viewer = { user_id: user.user_id, role: membership.role }
    const { project_id } = project
    const issues = useProjectIssues(workspace, project_id)
    const epics = useProjectEpics(workspace, project_id)
    const releases = useProjectReleases(workspace, project_id)
    const issue = view.kind === "issue" && issues.issues.find((item) => item.issue_id === view.issue_id)
    const epic = "epic_id" in view && epics.epics.find((item) => item.epic_id === view.epic_id)
    const release = view.kind === "release" && releases.releases.find((item) => item.release_id === view.release_id)
    const list = view.kind === "issues" || view.kind === "kanban"
    const title = list ? (view.kind === "kanban" ? "Kanban" : "Issues") :
        (issue && issueKey(project, issue)) || (epic && epic.title) || (release && releaseLabel(release))
    const loading = issues.isLoading || epics.isLoading || releases.isLoading
    useLayoutEffect(() => rename(tabId, title || (loading ? "Loading…" : "Unavailable")), [rename, tabId, title, loading])
    useLayoutEffect(() => {
        if (!active) return
        openIssue.current = (key) => {
            const target = issues.issues.find((item) => issueKey(project, item) === key)
            open(target ? { kind: "issue", project_id, issue_id: target.issue_id } : { kind: "unavailable" })
        }
        return () => { openIssue.current = null }
    }, [active, openIssue, issues.issues, project, project_id, open])

    if (list) {
        if (issues.isLoading && !issues.issues.length) return <IssueListLoading />
        if (issues.error) return <IssueListError message="Could not load issues" onRetry={issues.retry} />
        return <TrackerList workspace={workspace} project={project} view={view} />
    }
    if (!title) return loading ? <IssueListLoading /> : unavailable
    return (
        <PanelLayout>
            {issue && <Issue workspace={workspace} issueKey={title} viewer={viewer} />}
            {epic && <Epic workspace={workspace} projectKey={project.key} epic_id={epic.epic_id} />}
            {release && <Release workspace={workspace} projectKey={project.key} release_id={release.release_id} viewer={viewer} />}
        </PanelLayout>
    )
}

type TrackerListProps = {
    workspace: string
    project: ProjectData
    view: Extract<TrackerView, { kind: "issues" | "kanban" }>
}

function TrackerList({ workspace, project, view }: TrackerListProps) {
    const { project_id } = project
    const [search, setSearch] = useState<IssueViewSearch>({ layout: view.kind === "kanban" ? "board" : "list", tab: "all" })
    const [epicId, setEpic] = useState(view.epic_id)
    const [blocked, setBlocked] = useState(!!view.blocked)
    const membership = useBlockedIssues(workspace, project_id, blocked)
    const { epics, isLoading } = useProjectEpics(workspace, project_id)
    const epic = epics.find((item) => item.epic_id === epicId)
    const { assignable } = useWorkspacePeople(workspace)
    const labels = useWorkspaceLabels(workspace)
    const { releases } = useProjectReleases(workspace, project_id)
    const { apps } = useProjectApps(workspace, project_id)
    if (epicId && !epic) return isLoading ? <IssueListLoading /> : unavailable
    return (
        <>
            <IssueToolbar search={search} onSearchChange={(next) => {
                if (next.tab === "trashed") {
                    setEpic(undefined)
                    setBlocked(false)
                }
                setSearch(next)
            }} people={assignable}
                labels={projectLabels(labels, project_id)} releases={releases} apps={apps} />
            <RemovableChips
                aria-label="Issue filters"
                className="px-3 py-1"
                chips={[
                    ...(epic ? [{ id: "epic", label: epic.title }] : []),
                    ...(blocked ? [{ id: "blocked", label: "Blocked" }] : []),
                ]}
                onRemove={(id) => id === "epic" ? setEpic(undefined) : setBlocked(false)}
            />
            {membership.isLoading ? <IssueListLoading /> : membership.isError ? (
                <IssueListError message="Could not load blocked issues" onRetry={() => void membership.refetch()} />
            ) : search.tab === "trashed" ? (
                <TrashedIssues workspace={workspace} project={project} search={search} />
            ) : (
                <ProjectIssues workspace={workspace} project={project} search={search} epicId={epicId}
                    blockedIds={blocked ? membership.data : undefined} focus={view}
                    empty={<EmptyState icon={<ListFilter />} title="No issues match these filters." />} />
            )}
        </>
    )
}

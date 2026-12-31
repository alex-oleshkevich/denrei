import { EmptyState, Toolbar } from "@denrei/kit/components/app/chrome"
import { Person } from "@denrei/kit/components/app/people"
import { PropGroup } from "@denrei/kit/components/app/properties"
import { CollapsibleLabel, ResponsiveTabs, SplitView, type TabItem } from "@denrei/kit/components/app/responsive"
import { ErrorState, NotFoundState } from "@denrei/kit/components/app/route-states"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { Button } from "@denrei/kit/components/ui/button"
import { toast } from "@denrei/kit/components/ui/toast"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { Link, useLocation, useNavigate } from "@tanstack/react-router"
import { CircleDot, ListPlus, Plus } from "lucide-react"
import { memo, useState } from "react"
import {
    CommandButton,
    type CommandContext,
    commandActions,
    commandIdsOf,
    type EpicPickerKind,
    openOverlay,
    usePageCommandContext,
} from "@/commands"
import {
    createPickerStore,
    EpicStateIcon,
    type IssuePageViewer,
    type PickerStore,
    ProjectIssues,
    usePickerOpen,
    useProjectEpics,
    useProjectIssues,
    useReferenceChips,
    useReferenceSources,
    useWorkspacePeople,
} from "@/features/issues"
import { AddIssuesPicker, type AddIssuesPickerProps } from "@/features/issues/AddIssuesPicker"
import { useEpicPages } from "@/features/pages"
import { type ProjectData, useWorkspaceProjects } from "@/features/projects"
import { DetailLoading } from "@/layouts/DetailLoading"
import { ShellHeader } from "@/layouts/PanelLayout"
import { formatDate } from "@/lib/dates"
import { MANAGER_ROLES } from "@/lib/roles"
import { CategoryLegend } from "./CategoryBar"
import { DeleteEpicDialog } from "./DeleteEpicDialog"
import { EpicActivity, type EpicActivityProps } from "./EpicActivity"
import { EpicMain } from "./EpicMain"
import { EpicPages } from "./EpicPages"
import { EpicProperties, type EpicPropertiesProps } from "./EpicProperties"
import type { EpicDetailSearch } from "./epic-detail-search"
import { useEpicFeed } from "./epic-feed-data"
import { visibleEpics } from "./epics-search"

const EPIC_COMMAND_IDS = commandIdsOf("epic")
const PHONE_EPIC_COMMAND_IDS = ["new-issue", ...EPIC_COMMAND_IDS]

type EpicTab = "issues" | "activity"

const EPIC_TAB_ITEMS: readonly TabItem<EpicTab>[] = [
    { value: "issues", label: "Issues" },
    { value: "activity", label: "Activity" },
]

const reportFailure = (failure: unknown) =>
    toast.add({ title: failure instanceof Error ? failure.message : "Could not save the change", type: "error" })

export type EpicPageProps = {
    workspace: string
    projectKey: string
    epic_id: string
    viewer: IssuePageViewer
    search: EpicDetailSearch
    onSearchChange: (next: EpicDetailSearch) => void
}

export function EpicPage({ workspace, projectKey, ...props }: EpicPageProps) {
    const { projects, isLoading } = useWorkspaceProjects(workspace)
    const project = projects.find((candidate) => candidate.key === projectKey)

    if (project) return <ProjectEpicPage workspace={workspace} project={project} {...props} />
    if (isLoading) return <DetailLoading label="Loading epic" />
    return <EpicNotFound workspace={workspace} />
}

function EpicNotFound({ workspace }: { workspace: string }) {
    return (
        <>
            <ShellHeader crumbs={[{ label: "Epic not found" }]} />
            <NotFoundState line="Epic not found" home={<Link to="/$workspace/" params={{ workspace }} />} />
        </>
    )
}

type ProjectEpicPageProps = Omit<EpicPageProps, "projectKey"> & { project: ProjectData }

function ProjectEpicPage({ workspace, project, epic_id, viewer, search, onSearchChange }: ProjectEpicPageProps) {
    const navigate = useNavigate()
    const linkedCommentId = useLocation({ select: ({ hash }) => /^comment-(.+)$/.exec(hash)?.[1] })
    // A link to a comment opens the tab that shows it.
    const tab = search.tab ?? (linkedCommentId ? "activity" : "issues")
    // Once opened, the feed stays mounted behind the Issues tab, so unsent text survives a tab switch.
    const [feedEpicId, setFeedEpicId] = useState<string>()
    if (tab === "activity" && feedEpicId !== epic_id) setFeedEpicId(epic_id)
    const { epics, isLoading, error, retry, updateEpic, deleteEpic } = useProjectEpics(workspace, project.project_id)
    const { people, assignable } = useWorkspacePeople(workspace)
    const [isConfirmingDelete, setConfirmingDelete] = useState(false)
    const [pickers] = useState(() => createPickerStore<EpicPickerKind>())
    const [isAsideOpen, setAsideOpen] = useState(false)
    const isMobile = useIsMobile()
    const { issues, statuses, updateIssue } = useProjectIssues(workspace, project.project_id)
    const references = useReferenceSources(workspace, project, undefined, issues, statuses, assignable)
    const { renderLinkedReference } = useReferenceChips(workspace, project, issues, statuses, people)
    const epic = epics.find((candidate) => candidate.epic_id === epic_id)
    const preset = epic && { epic_id, project_id: project.project_id, title: epic.title, hue: epic.hue }
    const newIssue = () => openOverlay("createIssue", preset && { epic: preset })
    const ordered = visibleEpics(epics, { state: "all" })
    const position = ordered.findIndex((candidate) => candidate.epic_id === epic_id)
    const epicCommands: CommandContext["epic"] = preset && {
        epic_id,
        projectKey: project.key,
        issuePreset: preset,
        previousId: ordered[position - 1]?.epic_id,
        nextId: ordered[position + 1]?.epic_id,
        openPicker: (kind) => {
            // "Add issues" has its picker in the header; the others live in the aside, a closed sheet on phones.
            if (isMobile && kind !== "issues") setAsideOpen(true)
            pickers.setOpen(kind)
        },
        remove: () => setConfirmingDelete(true),
    }
    usePageCommandContext({ epic: epicCommands })

    if (!epic) {
        if (isLoading) return <DetailLoading label="Loading epic" />
        if (error)
            return (
                <ErrorState
                    message={error.message}
                    onReload={retry}
                    home={<Link to="/$workspace/" params={{ workspace }} />}
                />
            )
        return <EpicNotFound workspace={workspace} />
    }

    const lead = assignable.find((person) => person.id === epic.lead_id)

    const remove = () => {
        navigate({
            to: "/$workspace/projects/$key/$section",
            params: { workspace, key: project.key, section: "epics" },
        })
        deleteEpic(epic_id).catch(reportFailure)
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
                        id: "epics",
                        label: "Epics",
                        render: (
                            <Link
                                to="/$workspace/projects/$key/$section"
                                params={{ workspace, key: project.key, section: "epics" }}
                            />
                        ),
                    },
                    { id: epic_id, label: epic.title },
                ]}
                phoneTitle="Epics"
                wideActions={
                    <EpicAddIssues
                        pickers={pickers}
                        projectKey={project.key}
                        field="epic_id"
                        targetId={epic_id}
                        issues={issues}
                        getGroupTitle={(id) => epics.find((epic) => epic.epic_id === id)?.title}
                        align="end"
                        onChange={(issue_id, next) => updateIssue(issue_id, { epic_id: next }).catch(reportFailure)}
                    >
                        <Button variant="ghost">
                            <ListPlus />
                            <CollapsibleLabel>Add issues</CollapsibleLabel>
                        </Button>
                    </EpicAddIssues>
                }
                create={
                    <Button variant="ghost" onClick={newIssue}>
                        <Plus />
                        <CollapsibleLabel>New issue</CollapsibleLabel>
                    </Button>
                }
                actions={
                    <RowMenu
                        label="Epic actions"
                        className="size-8"
                        getActions={() =>
                            commandActions(isMobile ? PHONE_EPIC_COMMAND_IDS : EPIC_COMMAND_IDS, {
                                navigate,
                                workspace,
                                epic: epicCommands,
                            })
                        }
                    />
                }
            />
            <SplitView
                asideLabel="Properties"
                asideFirstWhenStacked
                asideOpen={isAsideOpen}
                onAsideOpenChange={setAsideOpen}
                storageKey="denrei.epic.properties"
                asideSummary={
                    <>
                        <EpicStateIcon state={epic.state} />
                        <Person person={lead} size={16} />
                        {epic.target_date && <span>{formatDate(`${epic.target_date}T00:00:00`)}</span>}
                    </>
                }
                main={
                    <EpicMain
                        epic={epic}
                        references={references}
                        renderReference={renderLinkedReference}
                        onChange={(change) =>
                            updateEpic(epic_id, change).catch((failure) => {
                                reportFailure(failure)
                                throw failure
                            })
                        }
                    >
                        <div className="-mx-4 mt-4">
                            <Toolbar
                                left={
                                    <ResponsiveTabs
                                        items={EPIC_TAB_ITEMS}
                                        value={tab}
                                        onChange={(next) =>
                                            onSearchChange(next === "activity" ? { tab: "activity" } : {})
                                        }
                                        aria-label="Epic sections"
                                    />
                                }
                            />
                        </div>
                        {feedEpicId === epic_id && (
                            <div hidden={tab !== "activity"}>
                                <EpicFeed
                                    key={epic_id}
                                    workspace={workspace}
                                    projectId={project.project_id}
                                    epicId={epic_id}
                                    viewer={viewer}
                                    people={people}
                                    renderReference={renderLinkedReference}
                                    linkedCommentId={linkedCommentId}
                                />
                            </div>
                        )}
                        {tab === "issues" && (
                            <div className="mt-2 flex max-h-[70vh] min-h-0 flex-col max-md:-mx-4">
                                <ProjectIssues
                                    key={project.project_id}
                                    workspace={workspace}
                                    project={project}
                                    epicId={epic_id}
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
                        )}
                    </EpicMain>
                }
                aside={
                    <EpicAside
                        pickers={pickers}
                        epic={epic}
                        people={assignable}
                        assignable={assignable}
                        onChange={(change) => updateEpic(epic_id, change).catch(reportFailure)}
                        workspace={workspace}
                        projectId={project.project_id}
                    />
                }
            />
            <DeleteEpicDialog open={isConfirmingDelete} onOpenChange={setConfirmingDelete} onConfirm={remove} />
        </>
    )
}

type EpicFeedProps = Pick<EpicActivityProps, "people" | "renderReference" | "linkedCommentId"> & {
    workspace: string
    projectId: string
    epicId: string
    viewer: IssuePageViewer
}

function EpicFeed({ workspace, projectId, epicId, viewer, ...props }: EpicFeedProps) {
    const { comments, activity, isLoading, hasError, retry, post, remove } = useEpicFeed(workspace, projectId, epicId)
    const { pages } = useEpicPages(workspace, projectId, epicId)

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
            onDelete={(commentId) => remove(commentId).catch(reportFailure)}
        />
    )
}

type EpicAsideProps = Omit<EpicPropertiesProps, "open" | "onOpenChange"> & {
    workspace: string
    projectId: string
    pickers: PickerStore<EpicPickerKind>
}

const EpicAside = memo(function EpicAside({ pickers, workspace, projectId, ...props }: EpicAsideProps) {
    const { open, openChange } = usePickerOpen(pickers)
    return (
        <>
            <EpicProperties {...props} open={open} onOpenChange={openChange} />
            {Object.values(props.epic.category_counts).some((count) => count > 0) && (
                <PropGroup title="Progress">
                    <CategoryLegend counts={props.epic.category_counts} />
                </PropGroup>
            )}
            <EpicPages
                workspace={workspace}
                projectId={projectId}
                epicId={props.epic.epic_id}
                open={open === "pages"}
                onOpenChange={openChange("pages")}
            />
        </>
    )
})

type EpicAddIssuesProps = Omit<AddIssuesPickerProps, "open" | "onOpenChange"> & {
    pickers: PickerStore<EpicPickerKind>
}

function EpicAddIssues({ pickers, ...props }: EpicAddIssuesProps) {
    const { open, openChange } = usePickerOpen(pickers)
    return <AddIssuesPicker {...props} open={open === "issues"} onOpenChange={openChange("issues")} />
}

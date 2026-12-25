import { BlockState } from "@denrei/kit/components/app/block-state"
import { EmptyState } from "@denrei/kit/components/app/chrome"
import { TabPills } from "@denrei/kit/components/app/responsive"
import { Button } from "@denrei/kit/components/ui/button"
import { toast } from "@denrei/kit/components/ui/toast"
import { Link } from "@tanstack/react-router"
import { FolderPlus } from "lucide-react"
import { useState } from "react"
import { commands, runCommand, useCommandEnv, usePageCommandContext } from "@/commands"
import { useWorkspaceProjects } from "@/features/projects"
import { ago } from "@/lib/dates"
import { ActionList, Briefing, GoalList, linkClass, NotificationList } from "./overview-blocks"
import { ALL_PROJECTS, type Overview, type OverviewGoal, useOverview, WAITING } from "./overview-sample"

const WRITING_MS = 1500

const notInPrototype = () => toast.add({ title: "Not part of the prototype" })

export type OverviewPageProps = { workspace: string; project?: string; onProjectChange: (project?: string) => void }

export function OverviewPage({ workspace, project, onProjectChange }: OverviewPageProps) {
    const result = useOverview()
    const env = useCommandEnv()
    const newProject = commands.find(({ id }) => id === "new-project")

    return (
        <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto flex w-full max-w-4xl flex-col gap-7 p-4 @md/panel:p-8">
                {result.status === "ready" && result.overview.projects.length > 0 ? (
                    <OverviewContent
                        workspace={workspace}
                        overview={result.overview}
                        project={project}
                        onProjectChange={onProjectChange}
                    />
                ) : (
                    <BlockState
                        isLoading={result.status === "loading"}
                        loadingLabel="Loading the overview"
                        error={result.status === "failed" ? "Check your connection and try again." : undefined}
                        errorTitle="Could not load the overview"
                        empty={
                            <EmptyState
                                icon={<FolderPlus />}
                                title="No projects yet"
                                description="Create a project to see what needs you and what happened."
                                action={
                                    newProject && (
                                        <Button onClick={() => runCommand(newProject, env)}>New project</Button>
                                    )
                                }
                            />
                        }
                    />
                )}
                <p className="text-fg-quaternary text-meta">Prototype with sample data</p>
            </div>
        </div>
    )
}

type OverviewContentProps = OverviewPageProps & { overview: Overview }

function OverviewContent({ workspace, overview, project, onProjectChange }: OverviewContentProps) {
    const { projects, briefing, actions } = overview
    const [results, setResults] = useState<Record<string, string>>({})
    const [writingFor, setWritingFor] = useState<string>()
    const [isExpanded, setIsExpanded] = useState(false)
    const [isWriting, setIsWriting] = useState(false)
    const [writtenAt, setWrittenAt] = useState(briefing?.written_at)
    const workspaceProjects = useWorkspaceProjects(workspace).projects

    const writeBriefing = () => {
        if (isWriting) return
        setIsWriting(true)
        setTimeout(() => {
            setIsWriting(false)
            setWrittenAt(new Date().toISOString())
        }, WRITING_MS)
    }
    usePageCommandContext({ overview: { writeBriefing } })

    const selected = projects.some(({ key }) => key === project) ? (project ?? ALL_PROJECTS) : ALL_PROJECTS
    const isShown = ({ project_key }: { project_key: string }) => selected === ALL_PROJECTS || project_key === selected
    const projectNames =
        selected === ALL_PROJECTS ? Object.fromEntries(projects.map(({ key, name }) => [key, name])) : undefined

    const goalState = (goal: OverviewGoal) => {
        const linked = actions.filter(({ goal_id }) => goal_id === goal.goal_id)
        if (linked.length === 0) return goal.state
        if (linked.some(({ action_id }) => !results[action_id])) return WAITING
        return linked.some(({ kind }) => kind === "approval") ? "Approved" : "Moving again"
    }

    const renderLink = (project_key: string, text: string) =>
        workspaceProjects.some(({ key }) => key === project_key) ? (
            <Link
                key={text}
                to="/$workspace/projects/$key/$section"
                params={{ workspace, key: project_key, section: "issues" }}
                className={linkClass}
            >
                {text}
            </Link>
        ) : (
            <button key={text} type="button" className={linkClass} onClick={notInPrototype}>
                {text}
            </button>
        )

    return (
        <>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <TabPills
                    aria-label="Project"
                    items={[
                        { value: ALL_PROJECTS, label: "All projects" },
                        ...projects.map(({ key, name }) => ({ value: key, label: name })),
                    ]}
                    value={selected}
                    onChange={(key) => onProjectChange(key || undefined)}
                    className="flex-wrap"
                />
                {briefing && writtenAt && <p className="text-fg-tertiary text-meta">Written {ago(writtenAt)}</p>}
            </div>
            <Briefing
                briefing={briefing && { ...briefing, paragraphs: briefing.paragraphs.filter(isShown) }}
                headline={briefing?.headlines[selected] ?? ""}
                isWriting={isWriting}
                onWrite={writeBriefing}
                renderLink={renderLink}
            />
            <div className="grid gap-7 @3xl/panel:grid-cols-[minmax(0,1fr)_14rem] @3xl/panel:gap-10">
                <div className="flex min-w-0 flex-col gap-7">
                    <ActionList
                        actions={actions.filter(isShown)}
                        results={results}
                        writingFor={writingFor}
                        projectNames={projectNames}
                        isExpanded={isExpanded}
                        onToggleExpanded={() => setIsExpanded(!isExpanded)}
                        onResult={(action_id, result) => {
                            setResults({ ...results, [action_id]: result ?? "" })
                            setWritingFor(undefined)
                        }}
                        onWriteAnswer={setWritingFor}
                        onOpenPullRequest={notInPrototype}
                    />
                    <NotificationList
                        notifications={overview.notifications.filter(isShown)}
                        projectNames={projectNames}
                    />
                </div>
                <GoalList
                    goals={overview.goals.filter(isShown).map((goal) => ({ ...goal, state: goalState(goal) }))}
                    groupBy={projectNames && projects}
                />
            </div>
        </>
    )
}

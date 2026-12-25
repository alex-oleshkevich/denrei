import { BlockState } from "@denrei/kit/components/app/block-state"
import { EmptyState } from "@denrei/kit/components/app/chrome"
import { CopyButton } from "@denrei/kit/components/app/copy-button"
import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { TabPills } from "@denrei/kit/components/app/responsive"
import { Button } from "@denrei/kit/components/ui/button"
import { toast } from "@denrei/kit/components/ui/toast"
import { cn } from "@denrei/kit/lib/utils"
import { Link } from "@tanstack/react-router"
import { FolderPlus } from "lucide-react"
import { type ReactNode, useState } from "react"
import { commands, runCommand, useCommandEnv, usePageCommandContext } from "@/commands"
import { useWorkspaceProjects } from "@/features/projects"
import { ago } from "@/lib/dates"
import { arrangeBlocks, type ShownBlock } from "./arrange-blocks"
import { ActionList, BlockText, Briefing, GoalList, linkClass, NotificationList } from "./overview-blocks"
import { ALL_PROJECTS, type Day, type Overview, type OverviewGoal, useOverview, WAITING } from "./overview-sample"
import { ChartBlock, PictureGrid, PullRequestList, ReleaseBlock } from "./work-blocks"

const WRITING_MS = 1500

const DAY_TABS = [
    { value: "normal", label: "Normal day" },
    { value: "release", label: "Release day" },
    { value: "quiet", label: "Quiet day" },
] as const

const notInPrototype = () => toast.add({ title: "Not part of the prototype" })

export type OverviewPageProps = {
    workspace: string
    project?: string
    day: Day
    onProjectChange: (project?: string) => void
    onDayChange: (day: Day) => void
}

export function OverviewPage({ workspace, project, day, onProjectChange, onDayChange }: OverviewPageProps) {
    const result = useOverview(day)
    const env = useCommandEnv()
    const newProject = commands.find(({ id }) => id === "new-project")
    const [isSentOpen, setIsSentOpen] = useState(false)
    const sent = result.status === "ready" ? JSON.stringify(result.overview.page, null, 2) : ""

    return (
        <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto flex w-full max-w-4xl flex-col gap-7 p-4 @md/panel:p-8">
                {result.status === "ready" && result.overview.facts.projects.length > 0 ? (
                    <OverviewContent
                        key={day}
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
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-line-secondary border-t pt-4">
                    <p className="text-fg-quaternary text-meta">Prototype with sample data</p>
                    <TabPills aria-label="Sample day" items={DAY_TABS} value={day} onChange={onDayChange} />
                    {sent && (
                        <Button variant="ghost" size="sm" onClick={() => setIsSentOpen(true)}>
                            What the agent sent
                        </Button>
                    )}
                </div>
                <DialogShell
                    open={isSentOpen}
                    onOpenChange={setIsSentOpen}
                    title="What the agent sent"
                    width={720}
                    secondary={{ label: "Close" }}
                    footerStart={<CopyButton text={sent} what="the page" />}
                >
                    <pre className="wrap-anywhere whitespace-pre-wrap rounded-md bg-band p-3 font-mono text-fg-secondary text-meta">
                        {sent}
                    </pre>
                </DialogShell>
            </div>
        </div>
    )
}

type OverviewContentProps = Pick<OverviewPageProps, "workspace" | "project" | "onProjectChange"> & {
    overview: Overview
}

function OverviewContent({ workspace, overview, project, onProjectChange }: OverviewContentProps) {
    const { facts, page } = overview
    const { projects, actions } = facts
    const [results, setResults] = useState<Record<string, string>>({})
    const [writingFor, setWritingFor] = useState<string>()
    const [isExpanded, setIsExpanded] = useState(false)
    const [isWriting, setIsWriting] = useState(false)
    const [writtenAt, setWrittenAt] = useState(page.written_at)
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
    const headline = selected === ALL_PROJECTS ? page.title : (page.project_titles[selected] ?? "")
    const projectNames =
        selected === ALL_PROJECTS ? Object.fromEntries(projects.map(({ key, name }) => [key, name])) : undefined
    const arranged = arrangeBlocks(page, facts, selected)
    const isAllDone = arranged.actions.every(({ items }) => items.every(({ action_id }) => results[action_id]))

    const goalState = (goal: OverviewGoal) => {
        const linked = actions.filter(({ goal_id }) => goal_id === goal.goal_id)
        if (linked.length === 0) return goal.state
        if (linked.some(({ action_id }) => !results[action_id])) return WAITING
        return linked.some(({ kind }) => kind === "approval") ? "Approved" : "Moving again"
    }
    const withState = (goals: OverviewGoal[]) => goals.map((goal) => ({ ...goal, state: goalState(goal) }))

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

    const renderBlock = (block: ShownBlock, index: number): ReactNode => {
        const key = `${block.type}-${index}`
        switch (block.type) {
            case "text":
                return <BlockText key={key} block={block} renderLink={renderLink} />
            case "actions":
                return (
                    <ActionList
                        key={key}
                        heading={block.heading}
                        actions={block.items}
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
                )
            case "notifications":
                return (
                    <NotificationList
                        key={key}
                        heading={block.heading}
                        notifications={block.items}
                        projectNames={projectNames}
                    />
                )
            case "goals":
                return (
                    <GoalList
                        key={key}
                        heading={block.heading}
                        goals={withState(block.items)}
                        groupBy={projectNames && projects}
                    />
                )
            case "pull_requests":
                return (
                    <PullRequestList
                        key={key}
                        heading={block.heading}
                        pullRequests={block.items}
                        projectNames={projectNames}
                        onOpenPullRequest={notInPrototype}
                    />
                )
            case "pictures":
                return <PictureGrid key={key} heading={block.heading} pictures={block.items} />
            case "release":
                return block.items.map((release) => (
                    <ReleaseBlock
                        key={key}
                        heading={block.heading}
                        release={release}
                        goals={withState(facts.goals.filter(({ goal_id }) => release.goal_ids.includes(goal_id)))}
                    />
                ))
            case "chart":
                return block.items.map((chart) => <ChartBlock key={key} heading={block.heading} chart={chart} />)
        }
    }

    const aside = arranged.rest.filter((block) => block.aside)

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
                {headline && <p className="text-fg-tertiary text-meta">Written {ago(writtenAt)}</p>}
            </div>
            <Briefing
                headline={headline}
                texts={arranged.opening}
                isWriting={isWriting}
                onWrite={writeBriefing}
                renderLink={renderLink}
            />
            <div className="grid gap-7 @3xl/panel:grid-cols-[minmax(0,1fr)_14rem] @3xl/panel:gap-10">
                <div className="flex min-w-0 flex-col gap-7">
                    {arranged.actions.map(renderBlock)}
                    {isAllDone && (
                        <p className={cn("text-fg-tertiary text-meta", arranged.actions.length > 0 && "-mt-5")}>
                            Nothing waits for you.
                        </p>
                    )}
                    {arranged.rest.filter((block) => !block.aside).map(renderBlock)}
                </div>
                {aside.length > 0 && <div className="flex min-w-0 flex-col gap-7">{aside.map(renderBlock)}</div>}
            </div>
        </>
    )
}

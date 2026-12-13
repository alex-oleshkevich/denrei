import { Toolbar } from "@denrei/kit/components/app/chrome"
import { CollapsibleLabel, ResponsiveTabs } from "@denrei/kit/components/app/responsive"
import { NotFoundState } from "@denrei/kit/components/app/route-states"
import { SearchField } from "@denrei/kit/components/app/search-field"
import { Button } from "@denrei/kit/components/ui/button"
import { Link, useNavigate } from "@tanstack/react-router"
import { Plus } from "lucide-react"
import { useState } from "react"
import { usePageCommandContext } from "@/commands"
import { ProjectHeader, useWorkspaceProjects } from "@/features/projects"
import { ShellHeader, type ShellHeaderProps } from "@/layouts/PanelLayout"
import { NewSessionComposer } from "./NewSessionComposer"
import { SessionFilters } from "./SessionFilters"
import { SessionList } from "./SessionList"
import { useSessions } from "./sessions-data"
import { SESSION_TAB_ITEMS, type SessionsSearch, tabOf, withTab } from "./sessions-search"
import { useNewSession } from "./use-new-session"

export type SessionsPageProps = {
    workspace: string
    projectKey?: string
    search: SessionsSearch
    onSearchChange: (next: SessionsSearch) => void
}

type StartSessionProps = { workspace: string; projectKey?: string }

function StartSession({ workspace, projectKey }: StartSessionProps) {
    const newSession = useNewSession(workspace, projectKey)

    return (
        <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-4 px-4 pb-16">
            <h2 className="font-medium text-fg-primary text-heading">Start a session</h2>
            <NewSessionComposer workspace={workspace} {...newSession} />
        </div>
    )
}

export function SessionsPage({ workspace, projectKey, search, onSearchChange }: SessionsPageProps) {
    const [query, setQuery] = useState("")
    const { sessions, isLoading, error, retry } = useSessions(workspace, projectKey)
    const { projects, isLoading: isLoadingProjects } = useWorkspaceProjects(workspace)
    const navigate = useNavigate()
    usePageCommandContext({
        sessions: {
            create: () =>
                navigate({ to: "/$workspace/sessions/new", params: { workspace }, search: { project: projectKey } }),
        },
    })

    if (projectKey && !isLoadingProjects && !projects.some((project) => project.key === projectKey)) {
        return (
            <>
                <ProjectHeader workspace={workspace} projectKey={projectKey} crumbs={[]} />
                <NotFoundState home={<Link to="/" />} />
            </>
        )
    }

    const hasNoSessions = !isLoading && !error && sessions.length === 0
    const header: ShellHeaderProps = {
        crumbs: [{ label: "Sessions" }],
        actions: (
            <Button
                variant="ghost"
                nativeButton={false}
                render={<Link to="/$workspace/sessions/new" params={{ workspace }} search={{ project: projectKey }} />}
            >
                <Plus />
                <CollapsibleLabel>New session</CollapsibleLabel>
            </Button>
        ),
        toolbar: !hasNoSessions && (
            <Toolbar
                left={
                    <ResponsiveTabs
                        items={SESSION_TAB_ITEMS}
                        value={tabOf(search)}
                        onChange={(tab) => onSearchChange(withTab(search, tab))}
                        aria-label="Session views"
                    />
                }
                right={
                    <>
                        <SearchField
                            label="Search sessions"
                            placeholder="Search sessions"
                            value={query}
                            onValueChange={setQuery}
                            className="w-48"
                        />
                        <SessionFilters
                            sessions={sessions}
                            projects={projects}
                            search={search}
                            isProjectScoped={projectKey !== undefined}
                            onSearchChange={onSearchChange}
                        />
                    </>
                }
            />
        ),
    }

    return (
        <>
            {projectKey ? (
                <ProjectHeader workspace={workspace} projectKey={projectKey} {...header} />
            ) : (
                <ShellHeader {...header} />
            )}
            {hasNoSessions ? (
                <StartSession workspace={workspace} projectKey={projectKey} />
            ) : (
                <SessionList
                    sessions={sessions}
                    isLoading={isLoading}
                    error={error}
                    onRetry={retry}
                    workspace={workspace}
                    projectKey={projectKey}
                    search={search}
                    query={query}
                    onClearFilters={() => {
                        setQuery("")
                        onSearchChange({})
                    }}
                />
            )}
        </>
    )
}

import { Toolbar } from "@denrei/kit/components/app/chrome"
import { Composer } from "@denrei/kit/components/app/composer"
import { CollapsibleLabel, ResponsiveTabs } from "@denrei/kit/components/app/responsive"
import { SearchField } from "@denrei/kit/components/app/search-field"
import { Button } from "@denrei/kit/components/ui/button"
import { Plus } from "lucide-react"
import { useState } from "react"
import { ShellHeader } from "@/layouts/PanelLayout"
import { SessionFilters } from "./SessionFilters"
import { SessionList } from "./SessionList"
import { newSessionPath } from "./session-paths"
import { useAgentChoices, useSessions } from "./sessions-data"
import { SESSION_TAB_ITEMS, type SessionsSearch, tabOf, withTab } from "./sessions-search"

export type SessionsPageProps = {
    workspace: string
    search: SessionsSearch
    onSearchChange: (next: SessionsSearch) => void
}

export function SessionsPage({ workspace, search, onSearchChange }: SessionsPageProps) {
    const [query, setQuery] = useState("")
    const { sessions, isLoading, error, retry } = useSessions(workspace)
    const { agents } = useAgentChoices(workspace)
    const agentName = agents.find((agent) => agent.runners.length > 0)?.name ?? "an agent"
    const hasNoSessions = !isLoading && !error && sessions.length === 0

    return (
        <>
            <ShellHeader
                crumbs={[{ label: "Sessions" }]}
                actions={
                    <Button variant="ghost" nativeButton={false} render={<a href={newSessionPath(workspace)} />}>
                        <Plus />
                        <CollapsibleLabel>New session</CollapsibleLabel>
                    </Button>
                }
                toolbar={
                    !hasNoSessions && (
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
                                        search={search}
                                        onSearchChange={onSearchChange}
                                    />
                                </>
                            }
                        />
                    )
                }
            />
            {hasNoSessions ? (
                <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-4 px-4 pb-16">
                    <h2 className="font-medium text-fg-primary text-heading">Start a session</h2>
                    <Composer
                        aria-label="Describe a task"
                        placeholder={`Describe a task for ${agentName}…`}
                        onSubmit={() => undefined}
                    />
                </div>
            ) : (
                <SessionList
                    sessions={sessions}
                    isLoading={isLoading}
                    error={error}
                    onRetry={retry}
                    workspace={workspace}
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

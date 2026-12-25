import { EmptyState, Toolbar } from "@denrei/kit/components/app/chrome"
import { CollapsibleLabel } from "@denrei/kit/components/app/responsive"
import { ErrorState } from "@denrei/kit/components/app/route-states"
import { SearchField } from "@denrei/kit/components/app/search-field"
import { Button } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { Link } from "@tanstack/react-router"
import { LayoutTemplate, ListFilter, Plus } from "lucide-react"
import { useDeferredValue, useMemo, useRef, useState } from "react"
import { openOverlay, usePageCommandContext } from "@/commands"
import { useWorkspaceProjects } from "@/features/projects"
import { ShellHeader } from "@/layouts/PanelLayout"
import { MockupFilters } from "./MockupFilters"
import { MockupGrid } from "./MockupGrid"
import { useMockupList } from "./mockup-queries"
import { useOpenMockup } from "./mockups-data"
import { filterMockups, type MockupsSearch } from "./mockups-search"
import { useKeptFocus } from "./use-kept-focus"
import { useMockupCommands } from "./use-mockup-commands"

const SKELETON_KEYS = ["first", "second", "third", "fourth", "fifth", "sixth"]
const MOCKUPS_PAGE = {}

const createMockup = () => openOverlay("createMockup")

export type MockupsPageProps = {
    workspace: string
    search: MockupsSearch
    onSearchChange: (next: MockupsSearch) => void
}

export function MockupsPage({ workspace, search, onSearchChange }: MockupsPageProps) {
    const [query, setQuery] = useState("")
    const deferredQuery = useDeferredValue(query.trim().toLowerCase())
    const { mockups, isLoading, error, retry } = useMockupList(workspace)
    const { projects } = useWorkspaceProjects(workspace)
    const shown = useMemo(() => filterMockups(mockups ?? [], search, deferredQuery), [mockups, search, deferredQuery])
    usePageCommandContext({ mockupsPage: MOCKUPS_PAGE })

    const { commandsFor, dialogs } = useMockupCommands(workspace, { onCreated: useOpenMockup(workspace) })

    const content = useRef<HTMLDivElement>(null)
    useKeptFocus(content, "[data-mockup-id]")

    return (
        <>
            <ShellHeader
                crumbs={[{ label: "Mockups" }]}
                create={
                    <Button variant="ghost" onClick={createMockup}>
                        <Plus />
                        <CollapsibleLabel>New mockup</CollapsibleLabel>
                    </Button>
                }
                toolbar={
                    !error &&
                    mockups?.length !== 0 && (
                        <Toolbar
                            left={
                                <SearchField
                                    label="Search mockups"
                                    placeholder="Search mockups"
                                    value={query}
                                    onValueChange={setQuery}
                                    className="w-48 max-md:order-last max-md:w-full"
                                />
                            }
                            right={
                                <MockupFilters search={search} onSearchChange={onSearchChange} projects={projects} />
                            }
                        />
                    )
                }
            />
            <div ref={content} tabIndex={-1} className="flex min-h-0 flex-1 flex-col outline-none">
                {error ? (
                    <ErrorState
                        line={error}
                        onReload={retry}
                        home={<Link to="/$workspace/inbox" params={{ workspace }} />}
                    />
                ) : isLoading || !mockups ? (
                    <GridSkeleton />
                ) : mockups.length === 0 ? (
                    <EmptyState
                        icon={<LayoutTemplate />}
                        title="No mockups yet"
                        description="Draw a screen here, or let an agent draw one in a plan."
                        action={
                            <Button onClick={createMockup}>
                                <Plus /> New mockup
                            </Button>
                        }
                    />
                ) : shown.length === 0 ? (
                    <EmptyState
                        icon={<ListFilter />}
                        title="No mockups match"
                        description="Try another word or clear the filters."
                        action={
                            <Button
                                variant="outline"
                                onClick={() => {
                                    setQuery("")
                                    onSearchChange({})
                                }}
                            >
                                Clear search and filters
                            </Button>
                        }
                    />
                ) : (
                    <MockupGrid workspace={workspace} mockups={shown} getCommands={commandsFor} />
                )}
            </div>
            {dialogs}
        </>
    )
}

function GridSkeleton() {
    return (
        <div
            role="status"
            aria-label="Loading mockups"
            className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,270px),1fr))] gap-4 overflow-hidden p-4"
        >
            {SKELETON_KEYS.map((key) => (
                <Skeleton key={key} className="h-[268px]" />
            ))}
        </div>
    )
}

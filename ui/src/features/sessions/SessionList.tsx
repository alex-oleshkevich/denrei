import { EmptyState } from "@denrei/kit/components/app/chrome"
import { List, positionStyle } from "@denrei/kit/components/app/list"
import { ErrorState } from "@denrei/kit/components/app/route-states"
import { Button } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { Link } from "@tanstack/react-router"
import { useVirtualizer } from "@tanstack/react-virtual"
import { Bot, ListFilter } from "lucide-react"
import { useDeferredValue, useMemo, useRef } from "react"
import { SessionRow } from "./SessionRow"
import type { SessionSummary } from "./sessions-data"
import { filterSessions, type SessionsSearch, type SessionTab, tabOf } from "./sessions-search"

const ROW_HEIGHT_PX = 40
const PHONE_ROW_HEIGHT_PX = 72
const OVERSCAN_ROWS = 12
const SKELETON_ROWS = 6
const LOADING_ROW_KEYS = Array.from({ length: SKELETON_ROWS }, (_, row) => `loading-${row}`)

const EMPTY_COPY: Record<SessionTab, { title: string; description: string }> = {
    open: { title: "No open sessions", description: "Start one, or check the Closed tab for earlier ones." },
    asking: { title: "No sessions asking", description: "Sessions waiting for your answer show up here." },
    closed: { title: "No closed sessions", description: "Sessions you close show up here." },
}

export type SessionListProps = {
    sessions: readonly SessionSummary[]
    isLoading: boolean
    error?: string
    onRetry: () => void
    workspace: string
    projectKey?: string
    search: SessionsSearch
    query: string
    onClearFilters: () => void
}

export function SessionList({
    sessions,
    isLoading,
    error,
    onRetry,
    workspace,
    projectKey,
    search,
    query,
    onClearFilters,
}: SessionListProps) {
    const deferredQuery = useDeferredValue(query.trim().toLowerCase())
    const shown = useMemo(() => filterSessions(sessions, search, deferredQuery), [sessions, search, deferredQuery])

    const isMobile = useIsMobile()
    const scrollRef = useRef<HTMLDivElement>(null)
    const virtualizer = useVirtualizer({
        count: shown.length,
        getScrollElement: () => scrollRef.current,
        estimateSize: () => (isMobile ? PHONE_ROW_HEIGHT_PX : ROW_HEIGHT_PX),
        getItemKey: (index) => shown[index]?.session_id ?? index,
        overscan: OVERSCAN_ROWS,
    })

    if (error) {
        return (
            <ErrorState line={error} onReload={onRetry} home={<Link to="/$workspace/inbox" params={{ workspace }} />} />
        )
    }

    if (isLoading) {
        return (
            <div className="flex flex-col" role="status" aria-label="Loading sessions">
                {LOADING_ROW_KEYS.map((rowKey) => (
                    <div key={rowKey} className="flex h-row items-center gap-3 px-4 max-md:h-18">
                        <Skeleton className="size-3.5 rounded-full" />
                        <Skeleton className="h-3 flex-1" />
                        <Skeleton className="size-4 max-md:hidden" />
                    </div>
                ))}
            </div>
        )
    }

    if (shown.length === 0 && deferredQuery === "" && !search.agent && !search.started_by && !search.project) {
        return (
            <EmptyState
                icon={<Bot />}
                {...EMPTY_COPY[tabOf(search)]}
                action={
                    <Button
                        variant="outline"
                        nativeButton={false}
                        render={
                            <Link
                                to="/$workspace/sessions/new"
                                params={{ workspace }}
                                search={{ project: projectKey }}
                            />
                        }
                    >
                        New session
                    </Button>
                }
            />
        )
    }

    if (shown.length === 0) {
        return (
            <EmptyState
                icon={<ListFilter />}
                title="No sessions match"
                description="Try another word or clear the filters."
                action={
                    <Button variant="outline" onClick={onClearFilters}>
                        Clear filters
                    </Button>
                }
            />
        )
    }

    return (
        <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto pb-4 max-md:pb-create-button">
            <List aria-label="Sessions" className="relative" style={{ height: virtualizer.getTotalSize() }}>
                {virtualizer.getVirtualItems().map((virtualItem) => {
                    const session = shown[virtualItem.index]
                    if (!session) return null
                    return (
                        <SessionRow
                            key={virtualItem.key}
                            ref={virtualizer.measureElement}
                            session={session}
                            workspace={workspace}
                            style={positionStyle(virtualItem.start)}
                            data-index={virtualItem.index}
                        />
                    )
                })}
            </List>
        </div>
    )
}

import { useVirtualizer } from "@tanstack/react-virtual"
import { useCallback, useEffect, useRef, useState } from "react"
import { agentNameOf, type SessionDetail, type SessionEntry, sentEntries } from "./sessions-data"
import { EntryView, WorkingRow } from "./timeline-items"

const ROW_ESTIMATE_PX = 48
const OVERSCAN_ROWS = 8
const AT_BOTTOM_PX = 80
const CLOCK_TICK_MS = 1000
export const CHAT_SCROLLBAR_VAR = "--chat-scrollbar"

type ChatRow =
    | { key: string; type: "earlier" }
    | { key: string; type: "entry"; entry: SessionEntry }
    | { key: string; type: "working"; startedAt: string; hasActivity: boolean }

function chatRows(session: SessionDetail): ChatRow[] {
    const rows: ChatRow[] = []
    const entries = sentEntries(session.entries)
    if (session.has_earlier) rows.push({ key: "earlier", type: "earlier" })
    for (const entry of entries) rows.push({ key: entry.entry_id, type: "entry", entry })

    if (session.status === "running") {
        const lastPrompt = entries
            .map((entry) => entry.kind === "prompt" && entry.steer !== "requested")
            .lastIndexOf(true)
        const prompt = entries[lastPrompt]
        rows.push({
            key: "working",
            type: "working",
            startedAt: prompt && "at" in prompt ? prompt.at : session.last_activity_at,
            hasActivity: lastPrompt < entries.length - 1,
        })
    }
    return rows
}

export type SessionChatProps = {
    session: SessionDetail
    workspace: string
    onAnswer: (entryId: string, optionId: string) => void
}

export function SessionChat({ session, workspace, onAnswer }: SessionChatProps) {
    const [openIds, setOpenIds] = useState<ReadonlySet<string>>(new Set())
    const [now, setNow] = useState(Date.now)
    const rows = chatRows(session)
    const agentName = agentNameOf(session)

    const isWorking = session.status === "running"
    useEffect(() => {
        if (!isWorking) return
        const timer = window.setInterval(() => setNow(Date.now()), CLOCK_TICK_MS)
        return () => window.clearInterval(timer)
    }, [isWorking])

    const scrollRef = useRef<HTMLDivElement>(null)
    const atBottom = useRef(true)
    const lastTotal = useRef(0)
    const virtualizer = useVirtualizer({
        count: rows.length,
        getScrollElement: () => scrollRef.current,
        estimateSize: () => ROW_ESTIMATE_PX,
        getItemKey: (index) => rows[index]?.key ?? index,
        overscan: OVERSCAN_ROWS,
        // Measured rows grow after they render; stay pinned to the end while the reader is there.
        onChange: (instance) => {
            const total = instance.getTotalSize()
            if (total === lastTotal.current) return
            lastTotal.current = total
            const element = scrollRef.current
            if (element && atBottom.current) element.scrollTop = element.scrollHeight
        },
    })

    useEffect(() => {
        const element = scrollRef.current
        if (!element) return
        const observer = new ResizeObserver(() => {
            // the dock below reads this width so its content edge matches the timeline's
            element.parentElement?.style.setProperty(
                CHAT_SCROLLBAR_VAR,
                `${element.offsetWidth - element.clientWidth}px`,
            )
            if (atBottom.current) element.scrollTop = element.scrollHeight
        })
        observer.observe(element)
        return () => observer.disconnect()
    }, [])

    const last = rows.length - 1
    useEffect(() => {
        if (atBottom.current) virtualizer.scrollToIndex(last, { align: "end" })
    }, [last, virtualizer])

    const onScroll = () => {
        const element = scrollRef.current
        if (element) atBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < AT_BOTTOM_PX
    }

    const onOpenChange = useCallback(
        (entryId: string, open: boolean) =>
            setOpenIds((previous) => {
                const next = new Set(previous)
                if (open) next.add(entryId)
                else next.delete(entryId)
                return next
            }),
        [],
    )

    const virtualRows = virtualizer.getVirtualItems().map((virtualRow) => {
        const row = rows[virtualRow.index]
        if (!row) return null
        return (
            <div
                key={virtualRow.key}
                data-index={virtualRow.index}
                ref={virtualizer.measureElement}
                className="absolute top-0 right-0 left-0 py-1"
                style={{ transform: `translateY(${virtualRow.start}px)` }}
            >
                {row.type === "earlier" && (
                    <p className="text-center text-fg-secondary text-ui">Earlier activity is not shown.</p>
                )}
                {row.type === "working" && (
                    <WorkingRow
                        agentName={agentName}
                        startedAt={row.startedAt}
                        hasActivity={row.hasActivity}
                        now={now}
                    />
                )}
                {row.type === "entry" && (
                    <EntryView
                        entry={row.entry}
                        agentName={agentName}
                        runner={session.runner}
                        workspace={workspace}
                        open={openIds.has(row.entry.entry_id)}
                        onOpenChange={onOpenChange}
                        onAnswer={onAnswer}
                    />
                )}
            </div>
        )
    })

    return (
        <div
            ref={scrollRef}
            onScroll={onScroll}
            // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll a chat that holds no focusable entry
            tabIndex={0}
            className="@container min-h-0 flex-1 overflow-auto px-4 outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-inset @md:px-8"
        >
            <div
                role="log"
                aria-label="Session chat"
                className="relative mx-auto w-full max-w-doc"
                style={{ height: virtualizer.getTotalSize() }}
            >
                {virtualRows}
            </div>
        </div>
    )
}

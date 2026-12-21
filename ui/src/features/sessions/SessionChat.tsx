import { cn } from "@denrei/kit/lib/utils"
import { useVirtualizer } from "@tanstack/react-virtual"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
    agentNameOf,
    isRunnerOffline,
    type SessionDetail,
    type SessionEntry,
    sentEntries,
    type ToolCall,
} from "./sessions-data"
import { EntryView, WorkingRow } from "./timeline-items"
import { ToolRow } from "./tool-views"

const ROW_ESTIMATE_PX = 48
const OVERSCAN_ROWS = 8
const AT_BOTTOM_PX = 80
const CLOCK_TICK_MS = 1000
export const CHAT_SCROLLBAR_VAR = "--chat-scrollbar"

type ChatRow =
    | { key: string; type: "earlier" }
    | { key: string; type: "entry"; entry: SessionEntry; nested?: boolean }
    | { key: string; type: "tools"; tools: ToolCall[]; firstId: string }
    | { key: string; type: "working"; startedAt: string; hasActivity: boolean }

const isWorkingNow = (session: SessionDetail) => session.status === "running" && !isRunnerOffline(session.runner)

function chatRows(session: SessionDetail, openIds: ReadonlySet<string>): ChatRow[] {
    const rows: ChatRow[] = []
    const entries = sentEntries(session.entries)
    if (session.has_earlier) rows.push({ key: "earlier", type: "earlier" })
    for (let index = 0; index < entries.length; index++) {
        const entry = entries[index]
        if (!entry) continue
        if (entry.kind !== "tool") {
            rows.push({ key: `entry:${entry.entry_id}`, type: "entry", entry })
            continue
        }

        const calls = [entry]
        let next = entries[index + 1]
        while (next?.kind === "tool") {
            calls.push(next)
            index++
            next = entries[index + 1]
        }
        const key = `tools:${entry.entry_id}`
        rows.push({ key, type: "tools", tools: calls.map((call) => call.tool), firstId: entry.entry_id })
        if (calls.length > 1 && openIds.has(key)) {
            for (const call of calls)
                rows.push({ key: `entry:${call.entry_id}`, type: "entry", entry: call, nested: true })
        }
    }

    if (isWorkingNow(session)) {
        const lastPrompt = entries
            .map((entry) => entry.kind === "prompt" && entry.steer !== "requested")
            .lastIndexOf(true)
        const prompt = entries[lastPrompt]
        rows.push({
            key: "working",
            type: "working",
            startedAt: prompt?.kind === "prompt" ? (prompt.sent_at ?? prompt.at) : session.last_activity_at,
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
    const rows = useMemo(() => chatRows(session, openIds), [session, openIds])
    const agentName = agentNameOf(session)

    const isWorking = isWorkingNow(session)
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
        const element = scrollRef.current
        if (element && element.scrollHeight <= element.clientHeight) atBottom.current = true
        if (atBottom.current) virtualizer.scrollToIndex(last, { align: "end" })
    }, [last, virtualizer])

    const onScroll = () => {
        const element = scrollRef.current
        if (element) atBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < AT_BOTTOM_PX
    }

    const setExpanded = useCallback(
        (key: string, open: boolean, firstId?: string) =>
            setOpenIds((previous) => {
                const next = new Set(previous)
                if (open) next.add(key)
                else next.delete(key)
                // Keep an open tool visible when another call turns it into a group.
                if (firstId && open) next.add(`entry:${firstId}`)
                if (firstId && !open) next.delete(`entry:${firstId}`)
                return next
            }),
        [],
    )
    const onOpenChange = useCallback(
        (entryId: string, open: boolean) => setExpanded(`entry:${entryId}`, open),
        [setExpanded],
    )

    const virtualRows = virtualizer.getVirtualItems().map((virtualRow) => {
        const row = rows[virtualRow.index]
        if (!row) return null
        return (
            <div
                key={virtualRow.key}
                data-index={virtualRow.index}
                ref={virtualizer.measureElement}
                className={cn("absolute top-0 right-0 left-0 py-1", row.type === "entry" && row.nested && "pl-6")}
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
                {row.type === "tools" && (
                    <ToolRow
                        tool={row.tools}
                        isRunnerOffline={isRunnerOffline(session.runner)}
                        open={openIds.has(row.key)}
                        onOpenChange={(open) => {
                            // Opening a group should keep its trigger in view, even at the bottom.
                            if (open && row.tools.length > 1) atBottom.current = false
                            setExpanded(row.key, open, row.tools.length === 1 ? row.firstId : undefined)
                        }}
                    />
                )}
                {row.type === "entry" && (
                    <EntryView
                        entry={row.entry}
                        agentName={agentName}
                        runner={session.runner}
                        workspace={workspace}
                        open={openIds.has(row.key)}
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

import { useVirtualizer } from "@tanstack/react-virtual"
import { memo, useCallback, useEffect, useRef, useState } from "react"
import type { SessionDetail, TimelineItem } from "./sessions-data"
import { OfflineNotice, TimelineItemView, WorkingRow } from "./timeline-items"

const ROW_ESTIMATE_PX = 48
const OVERSCAN_ROWS = 8
const AT_BOTTOM_PX = 80
const CLOCK_TICK_MS = 1000

type ChatRow =
    | { key: string; type: "offline" }
    | { key: string; type: "item"; item: TimelineItem }
    | { key: string; type: "working"; startedAt: string; hasSteps: boolean }

function chatRows(session: SessionDetail): ChatRow[] {
    const rows: ChatRow[] = []
    if (!session.runner_online) rows.push({ key: "offline", type: "offline" })
    for (const item of session.items) rows.push({ key: item.item_id, type: "item", item })

    if (session.status === "working") {
        const last = session.items.at(-1)
        const openTurn = last?.kind === "turn" && last.ended_at === null ? last : null
        const lastAt = last?.kind === "turn" ? (last.ended_at ?? last.started_at) : last?.at
        const startedAt = openTurn?.started_at ?? lastAt ?? session.started_at
        rows.push({ key: "working", type: "working", startedAt, hasSteps: (openTurn?.steps.length ?? 0) > 0 })
    }
    return rows
}

export type SessionChatProps = {
    session: SessionDetail
    onAnswer: (itemId: string, answer: string) => void
    onOtherAnswer: () => void
    onRetry: (itemId: string) => void
}

export const SessionChat = memo(function SessionChat({ session, onAnswer, onOtherAnswer, onRetry }: SessionChatProps) {
    const [openIds, setOpenIds] = useState<ReadonlySet<string>>(new Set())
    const [now, setNow] = useState(Date.now)
    const rows = chatRows(session)
    const agentName = session.agent.name

    const isWorking = session.status === "working"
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

    const last = rows.length - 1
    useEffect(() => {
        if (atBottom.current) virtualizer.scrollToIndex(last, { align: "end" })
    }, [last, virtualizer])

    const onScroll = () => {
        const element = scrollRef.current
        if (element) atBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < AT_BOTTOM_PX
    }

    const onOpenChange = useCallback(
        (itemId: string, open: boolean) =>
            setOpenIds((previous) => {
                const next = new Set(previous)
                if (open) next.add(itemId)
                else next.delete(itemId)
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
                {row.type === "offline" && <OfflineNotice />}
                {row.type === "working" && (
                    <WorkingRow agentName={agentName} startedAt={row.startedAt} hasSteps={row.hasSteps} now={now} />
                )}
                {row.type === "item" && (
                    <TimelineItemView
                        item={row.item}
                        agentName={agentName}
                        runnerOnline={session.runner_online}
                        open={openIds.has(row.item.item_id)}
                        onOpenChange={onOpenChange}
                        onAnswer={onAnswer}
                        onOtherAnswer={onOtherAnswer}
                        onRetry={onRetry}
                        now={row.item.kind === "error" ? now : 0}
                    />
                )}
            </div>
        )
    })

    return (
        <div ref={scrollRef} onScroll={onScroll} className="@container min-h-0 flex-1 overflow-auto px-4 @md:px-8">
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
})

import { cn } from "@denrei/kit/lib/utils"
import { useVirtualizer } from "@tanstack/react-virtual"
import {
    type MouseEvent,
    type ReactNode,
    type Ref,
    useCallback,
    useEffect,
    useImperativeHandle,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from "react"
import {
    agentNameOf,
    isRunnerOffline,
    type SessionDetail,
    type SessionEntry,
    sentEntries,
    type ToolCall,
} from "./sessions-data"
import { EntryView, type EntryViewProps, WorkingRow } from "./timeline-items"
import { ToolRow } from "./tool-views"

const ROW_ESTIMATE_PX = 48
const OVERSCAN_ROWS = 8
const AT_BOTTOM_PX = 2
const CHAT_PADDING_PX = 16
const CLOCK_TICK_MS = 1000
const SHOWN_ENTRY_MS = 1800
export const CHAT_SCROLLBAR_VAR = "--chat-scrollbar"

type ChatRow =
    | { key: string; type: "earlier" }
    | { key: string; type: "entry"; entry: SessionEntry; nested?: boolean }
    | { key: string; type: "tools"; tools: ToolCall[]; firstId: string }
    | { key: string; type: "working"; startedAt: string; hasActivity: boolean }
    | { key: string; type: "turn-end"; promptId: string }

const isAtEnd = (element: HTMLElement) => element.scrollHeight - element.scrollTop - element.clientHeight < AT_BOTTOM_PX

const isWorkingNow = (session: SessionDetail) => session.status === "running" && !isRunnerOffline(session)

function chatRows(
    session: SessionDetail,
    openIds: ReadonlySet<string>,
    turnEnds: ReadonlyMap<string, ReactNode> | undefined,
): ChatRow[] {
    const rows: ChatRow[] = []
    let promptId: string | undefined
    const endTurn = () => {
        if (promptId && turnEnds?.has(promptId)) rows.push({ key: `end:${promptId}`, type: "turn-end", promptId })
    }
    const entries = sentEntries(session.entries)
    if (session.has_earlier) rows.push({ key: "earlier", type: "earlier" })
    for (let index = 0; index < entries.length; index++) {
        const entry = entries[index]
        if (!entry) continue
        if (entry.kind === "prompt") {
            endTurn()
            promptId = entry.entry_id
        }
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

    // The last turn has no end while the agent still writes it.
    if (session.status !== "running") endTurn()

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

export type SessionChatHandle = {
    scrollToEnd(): void
    showEntry(entry_id: string): void
    focusEntry(entry_id: string): void
}

export type SessionChatProps = {
    session: SessionDetail
    workspace: string
    onAnswer?: EntryViewProps["onAnswer"]
    /** What stands after the turn that a prompt started, by the id of the prompt. */
    turnEnds?: ReadonlyMap<string, ReactNode>
    ref?: Ref<SessionChatHandle>
}

export function SessionChat({ session, workspace, onAnswer, turnEnds, ref }: SessionChatProps) {
    const [openIds, setOpenIds] = useState<ReadonlySet<string>>(new Set())
    const [now, setNow] = useState(Date.now)
    const rows = useMemo(() => chatRows(session, openIds, turnEnds), [session, openIds, turnEnds])
    const agentName = agentNameOf(session)

    const isWorking = isWorkingNow(session)
    useEffect(() => {
        if (!isWorking) return
        const timer = window.setInterval(() => setNow(Date.now()), CLOCK_TICK_MS)
        return () => window.clearInterval(timer)
    }, [isWorking])

    const scrollRef = useRef<HTMLDivElement>(null)
    const atBottom = useRef(true)
    const restsAtEnd = useRef(true)
    const lastTop = useRef(0)
    const virtualizer = useVirtualizer({
        count: rows.length,
        getScrollElement: () => scrollRef.current,
        estimateSize: () => ROW_ESTIMATE_PX,
        getItemKey: (index) => rows[index]?.key ?? index,
        overscan: OVERSCAN_ROWS,
        paddingStart: CHAT_PADDING_PX,
        paddingEnd: CHAT_PADDING_PX,
    })
    const totalSize = virtualizer.getTotalSize()

    const settle = useCallback(() => {
        const element = scrollRef.current
        if (!element) return
        if (atBottom.current) {
            element.scrollTop = element.scrollHeight
            lastTop.current = element.scrollTop
        }
        restsAtEnd.current = isAtEnd(element)
    }, [])

    // biome-ignore lint/correctness/useExhaustiveDependencies: new activity resumes the pinning that opening a row stopped, if the chat still rests at its end
    useLayoutEffect(() => {
        if (restsAtEnd.current) atBottom.current = true
    }, [session])

    // biome-ignore lint/correctness/useExhaustiveDependencies: a new height needs a new pin
    useLayoutEffect(settle, [totalSize, settle])

    useEffect(() => {
        const element = scrollRef.current
        if (!element) return
        const observer = new ResizeObserver(() => {
            // the dock below reads this width so its content edge matches the timeline's
            element.parentElement?.style.setProperty(
                CHAT_SCROLLBAR_VAR,
                `${element.offsetWidth - element.clientWidth}px`,
            )
            settle()
        })
        observer.observe(element)
        return () => observer.disconnect()
    }, [settle])

    const [shownKey, setShownKey] = useState<string>()
    useEffect(() => {
        if (!shownKey) return
        const timer = window.setTimeout(() => setShownKey(undefined), SHOWN_ENTRY_MS)
        return () => window.clearTimeout(timer)
    }, [shownKey])

    useImperativeHandle(ref, () => ({
        scrollToEnd() {
            atBottom.current = true
            settle()
        },
        showEntry(entry_id) {
            const index = rows.findIndex(({ key }) => key === `entry:${entry_id}`)
            if (index < 0) return
            atBottom.current = false
            restsAtEnd.current = false
            virtualizer.scrollToIndex(index, { align: "center" })
            setShownKey(rows[index]?.key)
        },
        focusEntry(entry_id) {
            this.showEntry(entry_id)
            // A frame later the row is mounted and the command menu has given the focus back.
            requestAnimationFrame(() =>
                scrollRef.current?.querySelector<HTMLElement>(`[data-key="entry:${entry_id}"] button`)?.focus(),
            )
        },
    }))

    const onScroll = () => {
        const element = scrollRef.current
        if (!element) return
        const movedUp = element.scrollTop < lastTop.current
        lastTop.current = element.scrollTop
        // Pins and row measurements fire this event too; only a move up is the reader leaving the end.
        if (!isAtEnd(element) && !movedUp) return
        atBottom.current = isAtEnd(element)
        restsAtEnd.current = atBottom.current
    }

    const keepOpenedRowInPlace = (event: MouseEvent<HTMLElement>) => {
        if (!(event.target as Element).closest("[aria-expanded=false]")) return
        atBottom.current = false
        restsAtEnd.current = false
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
                data-key={row.key}
                ref={virtualizer.measureElement}
                className={cn(
                    "absolute top-0 right-0 left-0 rounded-md py-1 transition-colors duration-150",
                    row.type === "entry" && row.nested && "pl-6",
                    row.key === shownKey && "bg-brand/10",
                )}
                style={{ transform: `translateY(${virtualRow.start}px)` }}
            >
                {row.type === "earlier" && (
                    <p className="text-center text-fg-secondary text-ui">Earlier activity is not shown.</p>
                )}
                {row.type === "turn-end" && turnEnds?.get(row.promptId)}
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
                        isRunnerOffline={isRunnerOffline(session)}
                        open={openIds.has(row.key)}
                        onOpenChange={(open) =>
                            setExpanded(row.key, open, row.tools.length === 1 ? row.firstId : undefined)
                        }
                    />
                )}
                {row.type === "entry" && (
                    <EntryView
                        entry={row.entry}
                        agentName={agentName}
                        runner={session.runner}
                        is_assistant={session.is_assistant}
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
            onClickCapture={keepOpenedRowInPlace}
            // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll a chat that holds no focusable entry
            tabIndex={0}
            className="@container min-h-0 flex-1 overflow-auto px-4 outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-inset @md:px-8"
        >
            <div
                role="log"
                aria-label="Session chat"
                className="relative mx-auto w-full max-w-doc"
                style={{ height: totalSize }}
            >
                {virtualRows}
            </div>
        </div>
    )
}

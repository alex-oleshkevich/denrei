import {
    type ReferenceSource,
    type RenderReference,
    type ResolveFile,
    RichTextView,
    type UploadFile,
} from "@denrei/editor"
import { CommentCard, CommentReply, type Reaction } from "@denrei/kit/components/app/activity"
import type { AgentChange } from "@denrei/kit/components/app/agent-change"
import { ConfirmDialog } from "@denrei/kit/components/app/confirm-dialog"
import { positionStyle } from "@denrei/kit/components/app/list"
import type { PersonOption } from "@denrei/kit/components/app/pickers"
import { Button } from "@denrei/kit/components/ui/button"
import { KeyboardInset } from "@denrei/kit/components/ui/mobile-sheet"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { defaultRangeExtractor, type Range } from "@tanstack/react-virtual"
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { compactAgo } from "@/lib/dates"
import { WithAgentChange } from "@/lib/live"
import { usePageVirtualizer } from "@/lib/use-page-virtualizer"
import { CommentBox } from "./CommentBox"
import { CommentFiles } from "./CommentFiles"
import type { CommentData } from "./issue-feed-data"

const ENTRY_ESTIMATE_PX = 72
const REACTION_CHOICES = ["👍", "❤️", "🎉", "👀"]

const focusElement = (element: HTMLElement | null) => element?.focus()

export type FeedEntry = { activity_id: string; created_at: string }

export type ActivityFeedProps<Entry extends FeedEntry> = {
    comments: readonly CommentData[]
    activity: readonly Entry[]
    describe: (entry: Entry, change?: AgentChange) => ReactNode
    /** Takes the place of the "Activity" heading. */
    heading?: ReactNode
    status?: ReactNode
    /** Comments without replies and reactions, drawn as a virtual list. */
    isFlat?: boolean
    linkedCommentId?: string
    people: readonly PersonOption[]
    currentUserId: string
    canManage: boolean
    isReadOnly?: boolean
    references?: readonly ReferenceSource[]
    renderReference?: RenderReference
    resolveFile?: ResolveFile
    upload?: UploadFile
    onPost: (body: string, fileIds: string[], parentId?: string) => Promise<unknown>
    onDelete: (commentId: string) => void
    onReact?: (commentId: string, emoji: string, isReacting: boolean) => void
}

const byTime = (a: { created_at: string }, b: { created_at: string }) => a.created_at.localeCompare(b.created_at)

export function ActivityFeed<Entry extends FeedEntry>({
    comments,
    activity,
    describe,
    heading,
    status,
    isFlat,
    linkedCommentId,
    people,
    currentUserId,
    canManage,
    isReadOnly,
    references,
    renderReference,
    resolveFile,
    upload,
    onPost,
    onDelete,
    onReact,
}: ActivityFeedProps<Entry>) {
    const [closedReplyId, setClosedReplyId] = useState<string>()
    const [deletingId, setDeletingId] = useState<string>()
    const [openReplyIds, setOpenReplyIds] = useState<readonly string[]>([])
    const section = useRef<HTMLElement>(null)
    const dock = useRef<HTMLDivElement>(null)
    const scrolledCommentId = useRef<string>(undefined)
    const isMobile = useIsMobile()

    // On phones the comment box is fixed to the screen, so the section ends with room for it.
    useLayoutEffect(() => {
        const list = section.current
        if (!isMobile || isReadOnly || !list || !dock.current) return
        const observer = new ResizeObserver(([entry]) => {
            list.style.paddingBottom = `${entry?.borderBoxSize[0]?.blockSize ?? 0}px`
        })
        observer.observe(dock.current)
        return () => {
            observer.disconnect()
            list.style.paddingBottom = ""
        }
    }, [isMobile, isReadOnly])

    // biome-ignore lint/correctness/useExhaustiveDependencies: the linked comment can arrive after the link opens
    useEffect(() => {
        if (isFlat || scrolledCommentId.current === linkedCommentId) return
        const linked = document.getElementById(`comment-${linkedCommentId}`)
        if (linkedCommentId && !linked) return
        linked?.scrollIntoView()
        linked?.focus({ preventScroll: true })
        scrolledCommentId.current = linkedCommentId
    }, [linkedCommentId, comments])

    const entries = useMemo(() => {
        const topLevel: CommentData[] = []
        const repliesOf = new Map<string, CommentData[]>()
        for (const comment of comments) {
            if (!comment.parent_id) {
                topLevel.push(comment)
                continue
            }
            const replies = repliesOf.get(comment.parent_id)
            if (replies) replies.push(comment)
            else repliesOf.set(comment.parent_id, [comment])
        }
        return [
            ...activity.map((entry) => ({ at: entry.created_at, id: entry.activity_id, activity: entry })),
            ...topLevel.map((comment) => ({
                at: comment.created_at,
                id: comment.comment_id,
                comment,
                replies: (repliesOf.get(comment.comment_id) ?? []).sort(byTime),
            })),
        ].sort((a, b) => a.at.localeCompare(b.at))
    }, [comments, activity])

    const closeReply = (comment_id: string) => setOpenReplyIds((ids) => ids.filter((id) => id !== comment_id))
    const personOf = (user_id: string) => people.find((person) => person.id === user_id)
    const nameOf = (user_id: string) => personOf(user_id)?.name ?? "Former member"
    const body = ({ body: markdown, files }: CommentData) => (
        <>
            <RichTextView
                markdown={markdown}
                renderReference={renderReference}
                resolveFile={resolveFile}
                variant="compact"
            />
            <CommentFiles files={files} resolveFile={resolveFile} />
        </>
    )
    const isDeletingReply = comments.some((comment) => comment.comment_id === deletingId && comment.parent_id)
    const canDelete = (comment: CommentData) => !isReadOnly && (canManage || comment.author_id === currentUserId)
    const commentDescription = isFlat
        ? "The comment is removed for everyone."
        : "The comment and its replies are removed for everyone."
    const reactionsOf = (comment: CommentData): Reaction[] =>
        Object.entries(comment.reactions).map(([emoji, user_ids]) => ({
            emoji,
            names: user_ids.map(nameOf).join(", "),
            mine: user_ids.includes(currentUserId),
        }))

    const renderEntry = (entry: (typeof entries)[number]) => {
        if ("activity" in entry)
            return (
                <WithAgentChange key={entry.id} model="activity" id={entry.id}>
                    {(change) => describe(entry.activity, change)}
                </WithAgentChange>
            )

        const { comment } = entry
        return (
            <WithAgentChange key={entry.id} model="comments" id={entry.id}>
                {(change) => (
                    <CommentCard
                        id={`comment-${comment.comment_id}`}
                        change={change}
                        changeValue={comment.body}
                        isMarked={comment.comment_id === linkedCommentId}
                        person={personOf(comment.author_id)}
                        name={nameOf(comment.author_id)}
                        time={compactAgo(comment.created_at)}
                        timeTitle={new Date(comment.created_at).toLocaleString()}
                        body={body(comment)}
                        reactions={reactionsOf(comment)}
                        choices={REACTION_CHOICES}
                        onReact={
                            isReadOnly || !onReact
                                ? undefined
                                : (emoji) =>
                                      onReact(
                                          comment.comment_id,
                                          emoji,
                                          !comment.reactions[emoji]?.includes(currentUserId),
                                      )
                        }
                        onDelete={canDelete(comment) ? () => setDeletingId(comment.comment_id) : undefined}
                    >
                        {entry.replies.map((reply) => (
                            <WithAgentChange key={reply.comment_id} model="comments" id={reply.comment_id}>
                                {(replyChange) => (
                                    <CommentReply
                                        id={`comment-${reply.comment_id}`}
                                        change={replyChange}
                                        changeValue={reply.body}
                                        isMarked={reply.comment_id === linkedCommentId}
                                        person={personOf(reply.author_id)}
                                        name={nameOf(reply.author_id)}
                                        time={compactAgo(reply.created_at)}
                                        timeTitle={new Date(reply.created_at).toLocaleString()}
                                        body={body(reply)}
                                        onDelete={
                                            canDelete(reply) ? () => setDeletingId(reply.comment_id) : undefined
                                        }
                                    />
                                )}
                            </WithAgentChange>
                        ))}
                        {isReadOnly || isFlat ? null : openReplyIds.includes(comment.comment_id) ? (
                            <CommentBox
                                autoFocus
                                onCancel={() => {
                                    closeReply(comment.comment_id)
                                    setClosedReplyId(comment.comment_id)
                                }}
                                onSubmit={(text) =>
                                    onPost(text, [], comment.comment_id).then(() =>
                                        closeReply(comment.comment_id),
                                    )
                                }
                                references={references}
                                renderReference={renderReference}
                            />
                        ) : (
                            <Button
                                ref={comment.comment_id === closedReplyId ? focusElement : undefined}
                                variant="ghost"
                                size="sm"
                                className="mt-3 self-start text-fg-tertiary"
                                onClick={() => {
                                    setOpenReplyIds((ids) => [...ids, comment.comment_id])
                                    setClosedReplyId(undefined)
                                }}
                            >
                                Reply
                            </Button>
                        )}
                    </CommentCard>
                )}
            </WithAgentChange>
        )
    }

    return (
        // Positioned, so the comment box's sr-only legend cannot stretch the shell, which scrollIntoView then shifts.
        <section
            ref={section}
            aria-label="Activity"
            className="relative mt-6 flex flex-col border-line-secondary border-t pt-5"
        >
            {heading ?? <h2 className="mb-2 font-medium text-body text-fg-primary">Activity</h2>}
            {status}
            {isFlat ? (
                <VirtualEntries entries={entries} renderEntry={renderEntry} linkedCommentId={linkedCommentId} />
            ) : (
                entries.map(renderEntry)
            )}
            {!isReadOnly && (
                <KeyboardInset>
                    <div
                        ref={dock}
                        className="max-md:fixed max-md:inset-x-0 max-md:bottom-[var(--mobile-nav-height,env(safe-area-inset-bottom))] max-md:focus-within:bottom-[max(var(--keyboard-inset,0px),var(--mobile-nav-height,env(safe-area-inset-bottom)))] max-md:z-10 max-md:bg-panel max-md:px-4"
                    >
                        <CommentBox
                            onSubmit={onPost}
                            upload={upload}
                            references={references}
                            renderReference={renderReference}
                        />
                    </div>
                </KeyboardInset>
            )}
            <ConfirmDialog
                open={deletingId !== undefined}
                onOpenChange={(open) => !open && setDeletingId(undefined)}
                title={isDeletingReply ? "Delete reply?" : "Delete comment?"}
                description={isDeletingReply ? "The reply is removed for everyone." : commentDescription}
                confirmLabel="Delete"
                onConfirm={() => deletingId && onDelete(deletingId)}
            />
        </section>
    )
}

type VirtualEntriesProps<Item extends { id: string }> = {
    entries: readonly Item[]
    renderEntry: (entry: Item) => ReactNode
    linkedCommentId?: string
}

function VirtualEntries<Item extends { id: string }>({
    entries,
    renderEntry,
    linkedCommentId,
}: VirtualEntriesProps<Item>) {
    const linkedIndex = linkedCommentId ? entries.findIndex((entry) => entry.id === linkedCommentId) : -1
    const getItemKey = useCallback((index: number) => entries[index]?.id ?? index, [entries])
    // The linked comment is always drawn, so the link can scroll to it and focus it.
    const rangeExtractor = useCallback(
        (range: Range) => {
            const indexes = defaultRangeExtractor(range)
            if (linkedIndex < 0 || indexes.includes(linkedIndex)) return indexes
            return [...indexes, linkedIndex].sort((a, b) => a - b)
        },
        [linkedIndex],
    )
    const { virtualizer, listRef, scrollMargin } = usePageVirtualizer({
        count: entries.length,
        rowEstimatePx: ENTRY_ESTIMATE_PX,
        getItemKey,
        rangeExtractor,
    })
    const items = virtualizer.getVirtualItems()
    const isLinkedDrawn = items.some((item) => item.index === linkedIndex)

    // The rows above are not measured yet, so the list scrolls itself and corrects the position as it measures them.
    // biome-ignore lint/correctness/useExhaustiveDependencies: a comment that moves in the list must not scroll again
    useEffect(() => {
        if (!isLinkedDrawn) return
        virtualizer.scrollToIndex(linkedIndex, { align: "start" })
        document.getElementById(`comment-${linkedCommentId}`)?.focus({ preventScroll: true })
    }, [isLinkedDrawn, linkedCommentId])

    return (
        <div
            ref={listRef}
            id="activity-entries"
            className="relative scroll-mt-4"
            style={{ height: virtualizer.getTotalSize() }}
        >
            {items.map((item) => {
                const entry = entries[item.index]
                return (
                    entry && (
                        <div
                            key={item.key}
                            ref={virtualizer.measureElement}
                            data-index={item.index}
                            style={positionStyle(item.start - scrollMargin)}
                        >
                            {renderEntry(entry)}
                        </div>
                    )
                )
            })}
        </div>
    )
}

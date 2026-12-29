import {
    type ReferenceSource,
    type RenderReference,
    type ResolveFile,
    RichTextView,
    type UploadFile,
} from "@denrei/editor"
import { CommentCard, CommentReply, FeedEvent, type Reaction } from "@denrei/kit/components/app/activity"
import { ConfirmDialog } from "@denrei/kit/components/app/confirm-dialog"
import { Person } from "@denrei/kit/components/app/people"
import { Button } from "@denrei/kit/components/ui/button"
import { KeyboardInset } from "@denrei/kit/components/ui/mobile-sheet"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { GitFork } from "lucide-react"
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { compactAgo } from "@/lib/dates"
import { type ActivityLookups, describeActivity } from "./activity-text"
import { CommentBox } from "./CommentBox"
import { CommentFiles } from "./CommentFiles"
import type { ActivityData, CommentData } from "./issue-feed-data"
import { AVATAR_SIZE } from "./issues-data"

const REACTION_CHOICES = ["👍", "❤️", "🎉", "👀"]

const PULL_REQUEST_VERBS: Record<string, string> = {
    "pull_request.opened": "opened",
    "pull_request.closed": "closed",
    "pull_request.merged": "merged",
    "pull_request.approved": "approved",
    "pull_request.ci_failed": "woke the agent: CI failed on",
}

const focusElement = (element: HTMLElement | null) => element?.focus()

export type IssueActivityProps = ActivityLookups & {
    comments: readonly CommentData[]
    activity: readonly ActivityData[]
    status?: React.ReactNode
    linkedCommentId?: string
    currentUserId: string
    canManage: boolean
    references?: readonly ReferenceSource[]
    renderReference?: RenderReference
    resolveFile?: ResolveFile
    upload?: UploadFile
    onPost: (body: string, fileIds: string[], parentId?: string) => Promise<unknown>
    onDelete: (commentId: string) => void
    onReact: (commentId: string, emoji: string, isReacting: boolean) => void
}

const byTime = (a: { created_at: string }, b: { created_at: string }) => a.created_at.localeCompare(b.created_at)

export const IssueActivity = memo(function IssueActivity({
    comments,
    activity,
    status,
    linkedCommentId,
    people,
    statuses,
    labels,
    releases,
    apps,
    epics,
    currentUserId,
    canManage,
    references,
    renderReference,
    resolveFile,
    upload,
    onPost,
    onDelete,
    onReact,
}: IssueActivityProps) {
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
        if (!isMobile || !list || !dock.current) return
        const observer = new ResizeObserver(([entry]) => {
            list.style.paddingBottom = `${entry?.borderBoxSize[0]?.blockSize ?? 0}px`
        })
        observer.observe(dock.current)
        return () => {
            observer.disconnect()
            list.style.paddingBottom = ""
        }
    }, [isMobile])

    // biome-ignore lint/correctness/useExhaustiveDependencies: the linked comment can arrive after the link opens
    useEffect(() => {
        if (scrolledCommentId.current === linkedCommentId) return
        const linked = document.getElementById(`comment-${linkedCommentId}`)
        if (linkedCommentId && !linked) return
        linked?.scrollIntoView()
        scrolledCommentId.current = linkedCommentId
    }, [linkedCommentId, comments])

    const entries = useMemo(() => {
        const topLevel = comments.filter((comment) => !comment.parent_id)
        return [
            ...activity.map((entry) => ({ at: entry.created_at, id: entry.activity_id, activity: entry })),
            ...topLevel.map((comment) => ({
                at: comment.created_at,
                id: comment.comment_id,
                comment,
                replies: comments.filter((reply) => reply.parent_id === comment.comment_id).sort(byTime),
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
    const canDelete = (comment: CommentData) => canManage || comment.author_id === currentUserId
    const reactionsOf = (comment: CommentData): Reaction[] =>
        Object.entries(comment.reactions).map(([emoji, user_ids]) => ({
            emoji,
            names: user_ids.map(nameOf).join(", "),
            mine: user_ids.includes(currentUserId),
        }))

    return (
        // Positioned, so the comment box's sr-only legend cannot stretch the shell, which scrollIntoView then shifts.
        <section
            ref={section}
            aria-label="Activity"
            className="relative mt-6 flex flex-col border-line-secondary border-t pt-5"
        >
            <h2 className="mb-2 font-medium text-body text-fg-primary">Activity</h2>
            {status}
            {entries.map((entry) => {
                if ("activity" in entry) {
                    const { activity: event } = entry
                    const pullRequestVerb = PULL_REQUEST_VERBS[event.kind]
                    if (pullRequestVerb) {
                        const { login, path, number, title } = event.data
                        return (
                            <FeedEvent key={entry.id} icon={<GitFork />} time={compactAgo(event.created_at)} singleLine>
                                <span className="max-w-32 shrink-0 truncate">{String(login)}</span>
                                <span>{pullRequestVerb}</span>
                                <a
                                    href={`https://github.com/${String(path)}/pull/${String(number)}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="truncate rounded-sm text-fg-secondary outline-none hover:text-fg-primary hover:underline focus-visible:ring-2 focus-visible:ring-focus"
                                >
                                    #{String(number)} {String(title)}
                                </a>
                            </FeedEvent>
                        )
                    }

                    return (
                        <FeedEvent
                            key={entry.id}
                            icon={
                                event.actor_name ? (
                                    <GitFork />
                                ) : (
                                    <Person person={personOf(event.actor_id)} size={AVATAR_SIZE} />
                                )
                            }
                            time={compactAgo(event.created_at)}
                        >
                            {event.actor_name ?? nameOf(event.actor_id)}
                            {event.on_behalf_of ? ` (for ${nameOf(event.on_behalf_of)})` : ""}{" "}
                            {describeActivity(event, { people, statuses, labels, releases, apps, epics })}
                        </FeedEvent>
                    )
                }

                const { comment } = entry
                return (
                    <CommentCard
                        key={entry.id}
                        id={`comment-${comment.comment_id}`}
                        isMarked={comment.comment_id === linkedCommentId}
                        person={personOf(comment.author_id)}
                        name={nameOf(comment.author_id)}
                        time={compactAgo(comment.created_at)}
                        timeTitle={new Date(comment.created_at).toLocaleString()}
                        body={body(comment)}
                        reactions={reactionsOf(comment)}
                        choices={REACTION_CHOICES}
                        onReact={(emoji) =>
                            onReact(comment.comment_id, emoji, !comment.reactions[emoji]?.includes(currentUserId))
                        }
                        onDelete={canDelete(comment) ? () => setDeletingId(comment.comment_id) : undefined}
                    >
                        {entry.replies.map((reply) => (
                            <CommentReply
                                key={reply.comment_id}
                                id={`comment-${reply.comment_id}`}
                                isMarked={reply.comment_id === linkedCommentId}
                                person={personOf(reply.author_id)}
                                name={nameOf(reply.author_id)}
                                time={compactAgo(reply.created_at)}
                                timeTitle={new Date(reply.created_at).toLocaleString()}
                                body={body(reply)}
                                onDelete={canDelete(reply) ? () => setDeletingId(reply.comment_id) : undefined}
                            />
                        ))}
                        {openReplyIds.includes(comment.comment_id) ? (
                            <CommentBox
                                autoFocus
                                onCancel={() => {
                                    closeReply(comment.comment_id)
                                    setClosedReplyId(comment.comment_id)
                                }}
                                onSubmit={(text) =>
                                    onPost(text, [], comment.comment_id).then(() => closeReply(comment.comment_id))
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
                )
            })}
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
            <ConfirmDialog
                open={deletingId !== undefined}
                onOpenChange={(open) => !open && setDeletingId(undefined)}
                title={isDeletingReply ? "Delete reply?" : "Delete comment?"}
                description={
                    isDeletingReply
                        ? "The reply is removed for everyone."
                        : "The comment and its replies are removed for everyone."
                }
                confirmLabel="Delete"
                onConfirm={() => deletingId && onDelete(deletingId)}
            />
        </section>
    )
})

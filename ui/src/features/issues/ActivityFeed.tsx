import {
    type ReferenceSource,
    type RenderReference,
    type ResolveFile,
    RichTextView,
    type UploadFile,
} from "@denrei/editor"
import { CommentCard, CommentReply, type Reaction } from "@denrei/kit/components/app/activity"
import { ConfirmDialog } from "@denrei/kit/components/app/confirm-dialog"
import type { PersonOption } from "@denrei/kit/components/app/pickers"
import { Button } from "@denrei/kit/components/ui/button"
import { Fragment, type ReactNode, useMemo, useState } from "react"
import { compactAgo } from "@/lib/dates"
import { CommentBox } from "./CommentBox"
import { CommentFiles } from "./CommentFiles"
import type { CommentData } from "./issue-feed-data"

const REACTION_CHOICES = ["👍", "❤️", "🎉", "👀"]

export type FeedEntry = { activity_id: string; created_at: string }

export type ActivityFeedProps<Entry extends FeedEntry> = {
    comments: readonly CommentData[]
    activity: readonly Entry[]
    describe: (entry: Entry) => ReactNode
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
    onReact: (commentId: string, emoji: string, isReacting: boolean) => void
}

const byTime = (a: { created_at: string }, b: { created_at: string }) => a.created_at.localeCompare(b.created_at)

export function ActivityFeed<Entry extends FeedEntry>({
    comments,
    activity,
    describe,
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
    const [deletingId, setDeletingId] = useState<string>()
    const [replyingToId, setReplyingToId] = useState<string>()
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
    const reactionsOf = (comment: CommentData): Reaction[] =>
        Object.entries(comment.reactions).map(([emoji, user_ids]) => ({
            emoji,
            names: user_ids.map(nameOf).join(", "),
            mine: user_ids.includes(currentUserId),
        }))

    return (
        <section aria-label="Activity" className="mt-6 flex flex-col border-line-secondary border-t pt-5">
            <h2 className="mb-2 font-medium text-body text-fg-primary">Activity</h2>
            {entries.map((entry) => {
                if ("activity" in entry) return <Fragment key={entry.id}>{describe(entry.activity)}</Fragment>

                const { comment } = entry
                return (
                    <CommentCard
                        key={entry.id}
                        person={personOf(comment.author_id)}
                        name={nameOf(comment.author_id)}
                        time={compactAgo(comment.created_at)}
                        timeTitle={new Date(comment.created_at).toLocaleString()}
                        body={body(comment)}
                        reactions={reactionsOf(comment)}
                        choices={REACTION_CHOICES}
                        onReact={
                            isReadOnly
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
                            <CommentReply
                                key={reply.comment_id}
                                person={personOf(reply.author_id)}
                                name={nameOf(reply.author_id)}
                                time={compactAgo(reply.created_at)}
                                timeTitle={new Date(reply.created_at).toLocaleString()}
                                body={body(reply)}
                                onDelete={canDelete(reply) ? () => setDeletingId(reply.comment_id) : undefined}
                            />
                        ))}
                        {isReadOnly ? null : replyingToId === comment.comment_id ? (
                            <CommentBox
                                autoFocus
                                onSubmit={(text) =>
                                    onPost(text, [], comment.comment_id).then(() => setReplyingToId(undefined))
                                }
                                references={references}
                                renderReference={renderReference}
                            />
                        ) : (
                            <Button
                                variant="ghost"
                                size="sm"
                                className="mt-3 self-start text-fg-tertiary"
                                onClick={() => setReplyingToId(comment.comment_id)}
                            >
                                Reply
                            </Button>
                        )}
                    </CommentCard>
                )
            })}
            {!isReadOnly && (
                <CommentBox
                    onSubmit={onPost}
                    upload={upload}
                    references={references}
                    renderReference={renderReference}
                />
            )}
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
}

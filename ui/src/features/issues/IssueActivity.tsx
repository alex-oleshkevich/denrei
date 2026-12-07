import { type ReferenceSource, type RenderReference, RichTextView } from "@denrei/editor"
import { CommentCard, CommentReply, FeedEvent, type Reaction } from "@denrei/kit/components/app/activity"
import { ConfirmDialog } from "@denrei/kit/components/app/confirm-dialog"
import { Person } from "@denrei/kit/components/app/people"
import { memo, useMemo, useState } from "react"
import { type ActivityLookups, describeActivity } from "./activity-text"
import { CommentBox } from "./CommentBox"
import type { ActivityData, CommentData } from "./issue-feed-data"
import { timeAgo } from "./issue-format"

const REACTION_CHOICES = ["👍", "❤️", "🎉", "👀"]
const AVATAR_SIZE = 16

export type IssueActivityProps = ActivityLookups & {
    comments: readonly CommentData[]
    activity: readonly ActivityData[]
    currentUserId: string
    canManage: boolean
    references?: readonly ReferenceSource[]
    renderReference?: RenderReference
    onPost: (body: string) => Promise<unknown>
    onDelete: (commentId: string) => void
    onReact: (commentId: string, emoji: string, isReacting: boolean) => void
}

const byTime = (a: { created_at: string }, b: { created_at: string }) => a.created_at.localeCompare(b.created_at)

export const IssueActivity = memo(function IssueActivity({
    comments,
    activity,
    people,
    statuses,
    labels,
    currentUserId,
    canManage,
    references,
    renderReference,
    onPost,
    onDelete,
    onReact,
}: IssueActivityProps) {
    const [deletingId, setDeletingId] = useState<string>()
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
    const body = (markdown: string) => (
        <RichTextView markdown={markdown} renderReference={renderReference} variant="compact" />
    )
    const reactionsOf = (comment: CommentData): Reaction[] =>
        Object.entries(comment.reactions).map(([emoji, user_ids]) => ({
            emoji,
            names: user_ids.map(nameOf).join(", "),
            mine: user_ids.includes(currentUserId),
        }))

    return (
        <section aria-label="Activity" className="mt-8 flex flex-col">
            {entries.map((entry) => {
                if ("activity" in entry) {
                    const { activity: event } = entry
                    return (
                        <FeedEvent
                            key={entry.id}
                            icon={<Person person={personOf(event.actor_id)} size={AVATAR_SIZE} />}
                            time={timeAgo(event.created_at)}
                        >
                            {nameOf(event.actor_id)} {describeActivity(event, { people, statuses, labels })}
                        </FeedEvent>
                    )
                }

                const { comment } = entry
                return (
                    <CommentCard
                        key={entry.id}
                        person={personOf(comment.author_id)}
                        name={nameOf(comment.author_id)}
                        time={timeAgo(comment.created_at)}
                        timeTitle={new Date(comment.created_at).toLocaleString()}
                        body={body(comment.body)}
                        reactions={reactionsOf(comment)}
                        choices={REACTION_CHOICES}
                        onReact={(emoji) =>
                            onReact(comment.comment_id, emoji, !comment.reactions[emoji]?.includes(currentUserId))
                        }
                        onDelete={
                            canManage || comment.author_id === currentUserId
                                ? () => setDeletingId(comment.comment_id)
                                : undefined
                        }
                    >
                        {entry.replies.map((reply) => (
                            <CommentReply
                                key={reply.comment_id}
                                person={personOf(reply.author_id)}
                                name={nameOf(reply.author_id)}
                                time={timeAgo(reply.created_at)}
                                timeTitle={new Date(reply.created_at).toLocaleString()}
                                body={body(reply.body)}
                            />
                        ))}
                    </CommentCard>
                )
            })}
            <CommentBox onSubmit={onPost} references={references} renderReference={renderReference} />
            <ConfirmDialog
                open={deletingId !== undefined}
                onOpenChange={(open) => !open && setDeletingId(undefined)}
                title="Delete comment?"
                description="The comment and its replies are removed for everyone."
                confirmLabel="Delete"
                onConfirm={() => deletingId && onDelete(deletingId)}
            />
        </section>
    )
})

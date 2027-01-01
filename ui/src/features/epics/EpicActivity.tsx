import { CommentEditor } from "@denrei/editor"
import { FeedEvent } from "@denrei/kit/components/app/activity"
import { Person } from "@denrei/kit/components/app/people"
import { Button } from "@denrei/kit/components/ui/button"
import { toast } from "@denrei/kit/components/ui/toast"
import { useMemo, useRef, useState } from "react"
import { ActivityFeed, type ActivityFeedProps, SectionStatus } from "@/features/issues"
import { compactAgo } from "@/lib/dates"
import { describeEpicActivity, type EpicPageTitle } from "./epic-activity-text"
import type { EpicActivityData, EpicCommentData } from "./epic-feed-data"

const AVATAR_SIZE = 16

export type EpicActivityProps = Pick<
    ActivityFeedProps<EpicActivityData>,
    "people" | "currentUserId" | "canManage" | "linkedCommentId" | "renderReference" | "onDelete"
> & {
    activity: readonly EpicActivityData[]
    comments: readonly EpicCommentData[]
    pages: readonly EpicPageTitle[]
    isLoading: boolean
    hasError: boolean
    onRetry: () => void
    onPost: (body: string) => Promise<unknown>
}

export function EpicActivity({ activity, comments, pages, isLoading, hasError, onRetry, ...feed }: EpicActivityProps) {
    const { people, renderReference, onPost } = feed
    const flatComments = useMemo(
        () => comments.map((comment) => ({ ...comment, issue_id: null, parent_id: null, reactions: {}, files: [] })),
        [comments],
    )
    const personOf = (user_id: string) => people.find((person) => person.id === user_id)
    const nameOf = (user_id: string) => personOf(user_id)?.name ?? "Former member"
    const isEmpty = !isLoading && !hasError && activity.length === 0 && comments.length === 0

    return (
        <ActivityFeed
            {...feed}
            // History that loads after the comments would move the linked comment away.
            linkedCommentId={isLoading ? undefined : feed.linkedCommentId}
            isFlat
            heading={<StatusUpdateBox onPost={onPost} renderReference={renderReference} />}
            status={
                isEmpty ? (
                    <p className="mt-3 text-fg-tertiary text-meta">No activity yet.</p>
                ) : (
                    <SectionStatus label="activity" isLoading={isLoading} hasError={hasError} onRetry={onRetry} />
                )
            }
            comments={flatComments}
            activity={activity}
            describe={(event) => (
                <FeedEvent
                    icon={<Person person={personOf(event.actor_id)} size={AVATAR_SIZE} />}
                    time={compactAgo(event.created_at)}
                >
                    {nameOf(event.actor_id)}
                    {event.on_behalf_of ? ` (for ${nameOf(event.on_behalf_of)})` : ""}{" "}
                    {describeEpicActivity(event, { people, pages })}
                </FeedEvent>
            )}
        />
    )
}

type StatusUpdateBoxProps = Pick<EpicActivityProps, "onPost" | "renderReference">

function StatusUpdateBox({ onPost, renderReference }: StatusUpdateBoxProps) {
    const [text, setText] = useState("")
    const [isPosting, setPosting] = useState(false)
    const isPostingRef = useRef(false)

    const send = (body: string) => {
        if (!body.trim() || isPostingRef.current) return
        isPostingRef.current = true
        setPosting(true)
        onPost(body.trim())
            .then(() => {
                setText("")
                toast.add({ title: "Update posted" })
            })
            .catch((failure) =>
                toast.add({
                    title: failure instanceof Error ? failure.message : "Could not post the update",
                    type: "error",
                }),
            )
            .finally(() => {
                isPostingRef.current = false
                setPosting(false)
            })
    }

    return (
        <div className="mb-3 flex flex-col gap-2">
            <h2 className="font-medium text-body text-fg-primary">Status update</h2>
            <div className="rounded-card border border-line-secondary bg-card p-card text-fg-primary shadow-card focus-within:ring-2 focus-within:ring-focus">
                <CommentEditor
                    value={text}
                    onChange={setText}
                    onSubmit={send}
                    renderReference={renderReference}
                    editable={!isPosting}
                    placeholder="Write a status update…"
                    aria-label="Status update"
                />
            </div>
            <Button className="self-start" disabled={!text.trim() || isPosting} onClick={() => send(text)}>
                Post update
            </Button>
        </div>
    )
}

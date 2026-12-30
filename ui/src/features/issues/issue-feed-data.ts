import { useLiveQuery } from "@tanstack/react-db"
import { useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { api, type TokenGetter } from "@/lib/api"
import { collectionCache, createWorkspaceCollection, deleteSynced } from "@/lib/live"

export type CommentFile = { file_id: string; name: string; mime: string; size: number }

export type CommentData = {
    comment_id: string
    issue_id: string | null
    release_id?: string | null
    parent_id: string | null
    author_id: string
    body: string
    reactions: Record<string, string[]>
    files: CommentFile[]
    created_at: string
}

export type ActivityData = {
    activity_id: string
    issue_id: string
    actor_id: string
    actor_name?: string | null
    on_behalf_of?: string | null
    kind: string
    data: Record<string, unknown>
    created_at: string
}

const issuePath = (slug: string, project_id: string, issue_id: string) =>
    `/api/workspaces/${encodeURIComponent(slug)}/projects/${project_id}/issues/${issue_id}`

function createCommentCollection(
    slug: string,
    path: string,
    subject: "issue_id" | "release_id",
    subject_id: string,
    getToken: TokenGetter,
) {
    return createWorkspaceCollection<CommentData>({
        slug,
        model: "comments",
        scope: subject_id,
        queryFn: () => api<CommentData[]>("GET", `${path}/comments`, undefined, getToken),
        getKey: (comment) => comment.comment_id,
        accepts: (comment) => comment[subject] === subject_id,
    })
}

function createActivityCollection(slug: string, project_id: string, issue_id: string, getToken: TokenGetter) {
    const path = issuePath(slug, project_id, issue_id)
    return createWorkspaceCollection<ActivityData>({
        slug,
        model: "activity",
        scope: issue_id,
        queryFn: () => api<ActivityData[]>("GET", `${path}/activity`, undefined, getToken),
        getKey: (entry) => entry.activity_id,
        accepts: (entry) => entry.issue_id === issue_id && !entry.kind?.startsWith("comment."),
    })
}

const commentCollections = collectionCache((collection: ReturnType<typeof createCommentCollection>) => collection)
const activityCollections = collectionCache((collection: ReturnType<typeof createActivityCollection>) => collection)

export function useComments(slug: string, path: string, subject: "issue_id" | "release_id", subject_id: string) {
    const { getToken } = useAuthAdapter()
    const comments = commentCollections(`${slug}:${subject_id}`, () =>
        createCommentCollection(slug, path, subject, subject_id, getToken),
    )
    const query = useLiveQuery(comments)

    const actions = useMemo(
        () => ({
            post: async (body: string, file_ids: string[], parent_id?: string) =>
                comments.utils.writeUpsert(
                    await api<CommentData>("POST", `${path}/comments`, { body, file_ids, parent_id }, getToken),
                ),
            remove: async (comment_id: string) => {
                await api<void>("DELETE", `${path}/comments/${comment_id}`, undefined, getToken)
                const replies = [...comments.values()].filter((comment) => comment.parent_id === comment_id)
                deleteSynced(comments, [comment_id, ...replies.map((reply) => reply.comment_id)])
            },
            react: async (comment_id: string, emoji: string, isReacting: boolean) =>
                comments.utils.writeUpsert(
                    await api<CommentData>(
                        isReacting ? "PUT" : "DELETE",
                        `${path}/comments/${comment_id}/reactions/${encodeURIComponent(emoji)}`,
                        undefined,
                        getToken,
                    ),
                ),
        }),
        [comments, path, getToken],
    )

    return {
        comments: query.data,
        isLoading: query.isLoading,
        hasError: query.isLoadingError || query.isSyncError,
        // A failed first load keeps the collection in error until reload(), so refetch() is not enough.
        retry: () => void (query.isLoadingError ? comments.reload() : comments.utils.refetch()).catch(() => undefined),
        ...actions,
    }
}

export function useIssueFeed(slug: string, project_id: string, issue_id: string) {
    const { getToken } = useAuthAdapter()
    const comments = useComments(slug, issuePath(slug, project_id, issue_id), "issue_id", issue_id)
    const activity = activityCollections(`${slug}:${issue_id}`, () =>
        createActivityCollection(slug, project_id, issue_id, getToken),
    )
    const activityQuery = useLiveQuery(activity)

    return {
        ...comments,
        activity: activityQuery.data,
        isLoading: comments.isLoading || activityQuery.isLoading,
        hasError: comments.hasError || activityQuery.isLoadingError || activityQuery.isSyncError,
        retry: () => {
            comments.retry()
            void (activityQuery.isLoadingError ? activity.reload() : activity.utils.refetch()).catch(() => undefined)
        },
    }
}

import { useLiveQuery } from "@tanstack/react-db"
import { useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { api, type TokenGetter } from "@/lib/api"
import { collectionCache, createWorkspaceCollection } from "@/lib/live"

export type CommentFile = { file_id: string; name: string; mime: string; size: number }

export type CommentData = {
    comment_id: string
    issue_id: string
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
    on_behalf_of?: string | null
    kind: string
    data: Record<string, unknown>
    created_at: string
}

const issuePath = (slug: string, project_id: string, issue_id: string) =>
    `/api/workspaces/${encodeURIComponent(slug)}/projects/${project_id}/issues/${issue_id}`

function createFeedCollections(slug: string, project_id: string, issue_id: string, getToken: TokenGetter) {
    const path = issuePath(slug, project_id, issue_id)
    const comments = createWorkspaceCollection<CommentData>({
        slug,
        model: "comments",
        scope: issue_id,
        queryFn: () => api<CommentData[]>("GET", `${path}/comments`, undefined, getToken),
        getKey: (comment) => comment.comment_id,
        accepts: (comment) => comment.issue_id === issue_id,
    })
    const activity = createWorkspaceCollection<ActivityData>({
        slug,
        model: "activity",
        scope: issue_id,
        queryFn: () => api<ActivityData[]>("GET", `${path}/activity`, undefined, getToken),
        getKey: (entry) => entry.activity_id,
        accepts: (entry) => entry.issue_id === issue_id,
    })
    return { comments, activity }
}

const feedCollections = collectionCache((collections: ReturnType<typeof createFeedCollections>) => collections.comments)

export function useIssueFeed(slug: string, project_id: string, issue_id: string) {
    const { getToken } = useAuthAdapter()
    const collections = feedCollections(`${slug}:${issue_id}`, () =>
        createFeedCollections(slug, project_id, issue_id, getToken),
    )
    const commentQuery = useLiveQuery(collections.comments)
    const activityQuery = useLiveQuery(collections.activity)

    const actions = useMemo(() => {
        const path = issuePath(slug, project_id, issue_id)
        const { comments } = collections
        return {
            post: async (body: string, file_ids: string[], parent_id?: string) =>
                comments.utils.writeUpsert(
                    await api<CommentData>("POST", `${path}/comments`, { body, file_ids, parent_id }, getToken),
                ),
            remove: async (comment_id: string) => {
                await api<void>("DELETE", `${path}/comments/${comment_id}`, undefined, getToken)
                comments.utils.writeDelete(comment_id)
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
        }
    }, [collections, slug, project_id, issue_id, getToken])

    return { comments: commentQuery.data, activity: activityQuery.data, ...actions }
}

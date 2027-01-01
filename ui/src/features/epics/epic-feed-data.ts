import { useLiveQuery } from "@tanstack/react-db"
import { useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { api, type TokenGetter } from "@/lib/api"
import { collectionCache, createWorkspaceCollection, deleteSynced } from "@/lib/live"

export type EpicCommentData = {
    comment_id: string
    epic_id: string
    author_id: string
    body: string
    created_at: string
    updated_at: string
}

export type EpicActivityData = {
    activity_id: string
    epic_id: string
    actor_id: string
    on_behalf_of?: string | null
    kind: string
    data: Record<string, unknown>
    created_at: string
}

const epicPath = (slug: string, project_id: string, epic_id: string) =>
    `/api/workspaces/${encodeURIComponent(slug)}/projects/${project_id}/epics/${epic_id}`

function createCommentCollection(slug: string, path: string, epic_id: string, getToken: TokenGetter) {
    return createWorkspaceCollection<EpicCommentData>({
        slug,
        model: "epic_comments",
        scope: epic_id,
        queryFn: () => api<EpicCommentData[]>("GET", `${path}/comments`, undefined, getToken),
        getKey: (comment) => comment.comment_id,
        accepts: (comment) => comment.epic_id === epic_id,
    })
}

function createActivityCollection(slug: string, path: string, epic_id: string, getToken: TokenGetter) {
    return createWorkspaceCollection<EpicActivityData>({
        slug,
        model: "activity",
        scope: epic_id,
        queryFn: () => api<EpicActivityData[]>("GET", `${path}/activity`, undefined, getToken),
        getKey: (entry) => entry.activity_id,
        accepts: (entry) => entry.epic_id === epic_id && !entry.kind?.startsWith("comment."),
    })
}

const commentCollections = collectionCache((collection: ReturnType<typeof createCommentCollection>) => collection)
const activityCollections = collectionCache((collection: ReturnType<typeof createActivityCollection>) => collection)

/** A hidden feed is not subscribed, so changes cost it nothing. */
export function useEpicFeed(slug: string, project_id: string, epic_id: string, isShown: boolean) {
    const { getToken } = useAuthAdapter()
    const path = epicPath(slug, project_id, epic_id)
    const comments = commentCollections(`${slug}:${epic_id}`, () =>
        createCommentCollection(slug, path, epic_id, getToken),
    )
    const activity = activityCollections(`${slug}:${epic_id}`, () =>
        createActivityCollection(slug, path, epic_id, getToken),
    )
    const commentsQuery = useLiveQuery(() => (isShown ? comments : null))
    const activityQuery = useLiveQuery(() => (isShown ? activity : null))

    const actions = useMemo(
        () => ({
            post: async (body: string) =>
                comments.utils.writeUpsert(await api<EpicCommentData>("POST", `${path}/comments`, { body }, getToken)),
            remove: async (comment_id: string) => {
                await api<void>("DELETE", `${path}/comments/${comment_id}`, undefined, getToken)
                deleteSynced(comments, [comment_id])
            },
        }),
        [comments, path, getToken],
    )

    return {
        comments: commentsQuery.data ?? [],
        activity: activityQuery.data ?? [],
        isLoading: commentsQuery.isLoading || activityQuery.isLoading,
        hasError:
            commentsQuery.isLoadingError ||
            commentsQuery.isSyncError ||
            activityQuery.isLoadingError ||
            activityQuery.isSyncError,
        // A failed first load keeps a collection in error until reload(), so refetch() is not enough.
        retry: () => {
            void (commentsQuery.isLoadingError ? comments.reload() : comments.utils.refetch()).catch(() => undefined)
            void (activityQuery.isLoadingError ? activity.reload() : activity.utils.refetch()).catch(() => undefined)
        },
        ...actions,
    }
}

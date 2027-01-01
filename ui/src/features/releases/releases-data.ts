import type { Hue } from "@denrei/kit/components/app/initial-mark"
import { createTransaction, useLiveQuery } from "@tanstack/react-db"
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query"
import { useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import type { DeliveryCategory } from "@/features/apps/DeliveryStatusIcon"
import type { ActivityData, IssueType } from "@/features/issues"
import { queryErrorOf } from "@/features/issues/issues-data"
import { ApiError, type ApiOptions, api, type TokenGetter } from "@/lib/api"
import { collectionCache, createWorkspaceCollection, deleteSynced, useLiveFetch } from "@/lib/live"
import { createSaveQueue } from "@/lib/live/save-queue"
import { workspaceQueryKey } from "@/lib/live/sync"
import type { ReleaseData } from "./release-parts"
import { useReleaseStatuses, withStatus } from "./release-statuses-data"

const RELEASES_MODEL = "releases"

export type ReleaseAppVersion = { app_id: string; version: string }

export type ReleaseAppRecord = ReleaseAppVersion & {
    delivery_status_id: string
    delivery_category: DeliveryCategory
    delivery_url: string | null
    delivered_at: string | null
}

export type ReleaseRecord = Omit<ReleaseData, "status"> & {
    project_id: string
    status_id: string
    apps: ReleaseAppRecord[]
    counted_issues: number
    completed_issues: number
    created_at: string
    updated_at: string
    deleted_at: string | null
}

export type ReleaseView = ReleaseRecord & Pick<ReleaseData, "status">

export type IssueRef = { issue_id: string; issue_key: string; title: string }

export type OutsideIssue = IssueRef & { release: string | null }

export type ReleaseIssue = IssueRef & {
    type: IssueType
    status_id: string
    priority: number
    assignee_id: string | null
    updated_at: string
    app_ids: string[]
}

export type Reason =
    | { kind: "no_issues" }
    | { kind: "open_issue"; issue: IssueRef }
    | { kind: "open_sub_issue"; issue: IssueRef; sub_issue: IssueRef }
    | { kind: "open_epic"; epic_id: string; title: string; issues: OutsideIssue[] }

export type Readiness = { reasons: Reason[]; is_target_date_past: boolean }

export type ReleaseEpic = {
    epic_id: string
    title: string
    hue: Hue
    completed_issues: number
    counted_issues: number
    outside_open_issues: OutsideIssue[]
}

export type ReleaseDetail = {
    release: ReleaseRecord & { release_notes: string }
    readiness: Readiness | null
    epics: ReleaseEpic[]
    issues: ReleaseIssue[]
}

export type ReleaseReply = ReleaseDetail & { version_hint: string | null }

export type ReleaseInput = {
    version?: string
    name?: string | null
    target_date?: string | null
    release_notes?: string
    apps?: { app_id: string; version?: string }[]
}

export type ReleaseChange = ReleaseInput & { status_id?: string }

export type ScopeIssue = { issue_id: string; key: string; title: string; is_trashed: boolean }

/** The data of a `release.issues_added` or `release.issues_removed` row; `from` and `to` are release ids. */
export type ScopeData = {
    issue_ids: string[]
    count: number
    late?: boolean
    reason?: string | null
    from?: string | null
    to?: string | null
    cause?: string | null
}

export type DeliveryData = {
    app_id: string
    version: string
    from: string
    to: string
    category: "pending" | "active" | "live" | "failed"
    url: string | null
}

export type ReleaseActivity = Omit<ActivityData, "issue_id"> & { release_id: string; issues?: ScopeIssue[] }

export type VersionBump = "patch" | "minor" | "major"

export type SuggestionParams = { bump?: VersionBump; target_date?: string; release_id?: string }

export type VersionSuggestion = { version: string | null; apps: ReleaseAppVersion[] }

const releasesPath = (slug: string, project_id: string) =>
    `/api/workspaces/${encodeURIComponent(slug)}/projects/${project_id}/releases`

function createReleaseCollection(slug: string, project_id: string, getToken: TokenGetter) {
    const releases: ReturnType<typeof createWorkspaceCollection<ReleaseRecord>> =
        createWorkspaceCollection<ReleaseRecord>({
            slug,
            model: RELEASES_MODEL,
            scope: project_id,
            queryFn: () => api<ReleaseRecord[]>("GET", releasesPath(slug, project_id), undefined, getToken),
            getKey: (release) => release.release_id,
            accepts: (release) => release.project_id === project_id,
            onDelete: async ({ transaction }) => {
                await Promise.all(
                    transaction.mutations.map(({ key }) =>
                        api("DELETE", `${releasesPath(slug, project_id)}/${key}`, undefined, getToken),
                    ),
                )
                deleteSynced(
                    releases,
                    transaction.mutations.map(({ key }) => key),
                )
            },
        })
    const { saveInOrder, isLatestSave } = createSaveQueue<ReleaseReply>()
    return { releases, saveInOrder, isLatestSave }
}

const releaseCollections = collectionCache(
    (collection: ReturnType<typeof createReleaseCollection>) => collection.releases,
)

/** The server's order: open and canceled ones by target date, released ones by release date, newest first. */
function releaseOrder(a: ReleaseRecord, b: ReleaseRecord) {
    if (a.stage === "released" && b.stage === "released")
        return (b.released_on ?? "").localeCompare(a.released_on ?? "")
    return (
        Number(a.stage === "released") - Number(b.stage === "released") ||
        (a.target_date ?? "9999-12-31").localeCompare(b.target_date ?? "9999-12-31") ||
        a.created_at.localeCompare(b.created_at)
    )
}

export function useProjectReleases(slug: string, project_id: string) {
    const { getToken } = useAuthAdapter()
    const client = useQueryClient()
    const collection = releaseCollections(`${slug}:${project_id}`, () =>
        createReleaseCollection(slug, project_id, getToken),
    )
    const query = useLiveQuery(collection.releases)

    const {
        statuses,
        isLoading: areStatusesLoading,
        error: statusError,
        retry: retryStatuses,
    } = useReleaseStatuses(slug, project_id)

    const releases = useMemo(
        () => [...query.data].sort(releaseOrder).flatMap((release) => withStatus(release, statuses) ?? []),
        [query.data, statuses],
    )
    const actions = useMemo(() => {
        const { releases: releaseCollection, saveInOrder, isLatestSave } = collection
        const path = releasesPath(slug, project_id)
        const save = (reply: ReleaseReply) => {
            const { release_notes, ...row } = reply.release
            releaseCollection.utils.writeUpsert(row)
            const { version_hint, ...detail } = reply
            client.setQueryData(workspaceQueryKey(slug, RELEASES_MODEL, row.release_id), detail)
            return reply
        }
        return {
            createRelease: async (input: ReleaseInput) => save(await api<ReleaseReply>("POST", path, input, getToken)),
            updateRelease: async (release_id: string, change: ReleaseChange) => {
                const send = async () => {
                    const saving = saveInOrder(release_id, () =>
                        api<ReleaseReply>("PATCH", `${path}/${release_id}`, change, getToken),
                    )
                    const reply = await saving
                    return isLatestSave(release_id, saving) ? save(reply) : reply
                }
                const status = statuses.find((candidate) => candidate.id === change.status_id)
                if (!status || !releaseCollection.has(release_id)) return send()
                let reply: ReleaseReply | undefined
                const transaction = createTransaction({
                    mutationFn: async () => {
                        reply = await send()
                    },
                })
                transaction.mutate(() =>
                    releaseCollection.update(release_id, (draft) => {
                        draft.status_id = status.id
                        draft.stage = status.stage
                    }),
                )
                await transaction.when("settled")
                return reply as ReleaseReply
            },
            updateDelivery: async (release_id: string, app_id: string, delivery_status_id: string) => {
                const send = async () => {
                    const saving = saveInOrder(release_id, () =>
                        api<ReleaseReply>(
                            "PATCH",
                            `${path}/${release_id}/apps/${app_id}/delivery`,
                            { status_id: delivery_status_id },
                            getToken,
                        ),
                    )
                    const reply = await saving
                    if (isLatestSave(release_id, saving)) save(reply)
                }
                if (!releaseCollection.has(release_id)) return send()
                const transaction = createTransaction({ mutationFn: send })
                transaction.mutate(() =>
                    releaseCollection.update(release_id, (draft) => {
                        const app = draft.apps.find((candidate) => candidate.app_id === app_id)
                        if (app) app.delivery_status_id = delivery_status_id
                    }),
                )
                await transaction.when("settled")
            },
            reloadRelease: async (release_id: string, options?: ApiOptions) => {
                const detail = await api<ReleaseDetail>("GET", `${path}/${release_id}`, undefined, getToken, options)
                if (detail.release.deleted_at) return undefined
                save({ ...detail, version_hint: null })
                return withStatus(detail.release, statuses)
            },
            shipRelease: async (release_id: string, released_on?: string, move_unfinished_to?: string) => {
                const body = { released_on, move_unfinished_to }
                return save(await api<ReleaseReply>("POST", `${path}/${release_id}/ship`, body, getToken))
            },
            deleteRelease: (release_id: string) => releaseCollection.delete(release_id).when("settled"),
            restoreRelease: async (release_id: string) => {
                const reply = save(
                    await api<ReleaseReply>("POST", `${path}/${release_id}/restore`, undefined, getToken),
                )
                client.setQueryData<ReleaseRecord[]>(
                    workspaceQueryKey(slug, RELEASES_MODEL, `trashed:${project_id}`),
                    (rows) => rows?.filter((release) => release.release_id !== release_id),
                )
                return reply
            },
        }
    }, [collection, client, slug, project_id, getToken, statuses])

    return {
        releases,
        statuses,
        isLoading: query.isLoading || areStatusesLoading,
        error: queryErrorOf(slug, project_id, RELEASES_MODEL, query.isSyncError || query.isLoadingError) ?? statusError,
        retry: () => {
            retryStatuses()
            const { releases: rows } = collection
            void (query.isLoadingError ? rows.reload() : rows.utils.refetch()).catch(() => undefined)
        },
        ...actions,
    }
}

export function useTrashedReleases(slug: string, project_id: string, isShown: boolean) {
    const { getToken } = useAuthAdapter()
    const { statuses, isLoading: areStatusesLoading, error: statusError, retry } = useReleaseStatuses(slug, project_id)
    const query = useLiveFetch(slug, RELEASES_MODEL, isShown ? `trashed:${project_id}` : undefined, () =>
        api<ReleaseRecord[]>("GET", `${releasesPath(slug, project_id)}?trashed=only`, undefined, getToken),
    )
    const data = useMemo(
        () => query.data?.flatMap((release) => withStatus(release, statuses) ?? []),
        [query.data, statuses],
    )

    return {
        data,
        isLoading: query.isLoading || areStatusesLoading,
        error: query.error ?? statusError,
        refetch: () => {
            retry()
            void query.refetch()
        },
    }
}

export function useRelease(slug: string, project_id: string, release_id: string) {
    const { getToken } = useAuthAdapter()
    const { releases } = useProjectReleases(slug, project_id)
    const { statuses, isLoading: areStatusesLoading, error: statusError, retry } = useReleaseStatuses(slug, project_id)
    const query = useLiveFetch(
        slug,
        [RELEASES_MODEL, "issues", "epics", "apps"],
        release_id,
        () => api<ReleaseDetail>("GET", `${releasesPath(slug, project_id)}/${release_id}`, undefined, getToken),
        { retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2 },
    )
    // The list row is the live one: it holds a status change before the detail loads again.
    const row = releases.find((candidate) => candidate.release_id === release_id)
    const detail = useMemo(() => {
        if (!query.data) return undefined
        const { status_id, stage, apps } = row ?? query.data.release
        const release = withStatus({ ...query.data.release, status_id, stage, apps }, statuses)
        return release && { ...query.data, release }
    }, [query.data, row, statuses])

    return {
        detail,
        isLoading: query.isLoading || areStatusesLoading,
        error: query.error ?? statusError,
        retry: () => {
            retry()
            void query.refetch()
        },
    }
}

export function useReleaseActivity(slug: string, project_id: string, release_id: string) {
    const { getToken } = useAuthAdapter()
    return useLiveFetch(slug, [RELEASES_MODEL, "activity"], `activity:${release_id}`, () =>
        api<ReleaseActivity[]>("GET", `${releasesPath(slug, project_id)}/${release_id}/activity`, undefined, getToken),
    )
}

export function useVersionSuggestion(slug: string, project_id: string, params: SuggestionParams, isWanted: boolean) {
    const { getToken } = useAuthAdapter()
    const search = new URLSearchParams(Object.entries(params).filter(([, value]) => value)).toString()
    return useQuery({
        queryKey: workspaceQueryKey(slug, "release-suggestion", project_id, search),
        queryFn: () =>
            api<VersionSuggestion>(
                "GET",
                `${releasesPath(slug, project_id)}/suggestion?${search}`,
                undefined,
                getToken,
            ),
        enabled: isWanted,
        placeholderData: keepPreviousData,
        staleTime: 0,
        gcTime: 0,
    })
}

import type { Hue } from "@denrei/kit/components/app/initial-mark"
import { useLiveQuery } from "@tanstack/react-db"
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query"
import { useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import type { ActivityData, IssueType } from "@/features/issues"
import { ApiError, api, type TokenGetter } from "@/lib/api"
import { collectionCache, createWorkspaceCollection, deleteSynced, useLiveFetch } from "@/lib/live"
import { createSaveQueue } from "@/lib/live/save-queue"
import { workspaceQueryKey } from "@/lib/live/sync"
import { queryClient } from "@/lib/query-client"
import type { ReleaseData, ReleaseStage } from "./release-parts"

const RELEASES_MODEL = "releases"

export type ReleaseAppVersion = { app_id: string; version: string }

export type ReleaseView = ReleaseData & {
    project_id: string
    status_id: string
    apps: ReleaseAppVersion[]
    created_at: string
    updated_at: string
    deleted_at: string | null
}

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
    release: ReleaseView & { notes: string; release_notes: string }
    readiness: Readiness | null
    epics: ReleaseEpic[]
    issues: ReleaseIssue[]
}

export type ReleaseReply = ReleaseDetail & { version_hint: string | null }

export type ReleaseInput = {
    version?: string
    name?: string | null
    target_date?: string | null
    notes?: string
    release_notes?: string
    apps?: { app_id: string; version?: string }[]
}

export type ReleaseChange = ReleaseInput & { stage?: Exclude<ReleaseStage, "released">; status_id?: string }

export type ReleaseActivity = Omit<ActivityData, "issue_id"> & { release_id: string }

export type VersionBump = "patch" | "minor" | "major"

export type SuggestionParams = { bump?: VersionBump; target_date?: string; release_id?: string }

export type VersionSuggestion = { version: string | null; apps: ReleaseAppVersion[] }

const releasesPath = (slug: string, project_id: string) =>
    `/api/workspaces/${encodeURIComponent(slug)}/projects/${project_id}/releases`

function createReleaseCollection(slug: string, project_id: string, getToken: TokenGetter) {
    const releases: ReturnType<typeof createWorkspaceCollection<ReleaseView>> = createWorkspaceCollection<ReleaseView>({
        slug,
        model: RELEASES_MODEL,
        scope: project_id,
        queryFn: () => api<ReleaseView[]>("GET", releasesPath(slug, project_id), undefined, getToken),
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
function releaseOrder(a: ReleaseView, b: ReleaseView) {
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

    const releases = useMemo(() => [...query.data].sort(releaseOrder), [query.data])
    const actions = useMemo(() => {
        const { releases: releaseCollection, saveInOrder, isLatestSave } = collection
        const path = releasesPath(slug, project_id)
        const save = (reply: ReleaseReply) => {
            const { notes, release_notes, ...row } = reply.release
            releaseCollection.utils.writeUpsert(row)
            const { version_hint, ...detail } = reply
            client.setQueryData(workspaceQueryKey(slug, RELEASES_MODEL, row.release_id), detail)
            return reply
        }
        return {
            createRelease: async (input: ReleaseInput) => save(await api<ReleaseReply>("POST", path, input, getToken)),
            updateRelease: async (release_id: string, change: ReleaseChange) => {
                const saving = saveInOrder(release_id, () =>
                    api<ReleaseReply>("PATCH", `${path}/${release_id}`, change, getToken),
                )
                const reply = await saving
                return isLatestSave(release_id, saving) ? save(reply) : reply
            },
            shipRelease: async (release_id: string, released_on?: string) =>
                save(await api<ReleaseReply>("POST", `${path}/${release_id}/ship`, { released_on }, getToken)),
            deleteRelease: (release_id: string) => releaseCollection.delete(release_id).when("settled"),
            restoreRelease: async (release_id: string) =>
                save(await api<ReleaseReply>("POST", `${path}/${release_id}/restore`, undefined, getToken)),
        }
    }, [collection, client, slug, project_id, getToken])

    return {
        releases,
        isLoading: query.isLoading,
        error:
            query.isSyncError || query.isLoadingError
                ? queryClient.getQueryState(workspaceQueryKey(slug, RELEASES_MODEL, project_id))?.error
                : undefined,
        retry: () => void collection.releases.utils.refetch(),
        ...actions,
    }
}

export function useTrashedReleases(slug: string, project_id: string, isShown: boolean) {
    const { getToken } = useAuthAdapter()
    return useLiveFetch(slug, RELEASES_MODEL, isShown ? `trashed:${project_id}` : undefined, () =>
        api<ReleaseView[]>("GET", `${releasesPath(slug, project_id)}?trashed=only`, undefined, getToken),
    )
}

export function useRelease(slug: string, project_id: string, release_id: string) {
    const { getToken } = useAuthAdapter()
    const query = useLiveFetch(
        slug,
        [RELEASES_MODEL, "issues", "epics", "apps"],
        release_id,
        () => api<ReleaseDetail>("GET", `${releasesPath(slug, project_id)}/${release_id}`, undefined, getToken),
        { retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2 },
    )
    return { detail: query.data, isLoading: query.isLoading, error: query.error, retry: () => void query.refetch() }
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

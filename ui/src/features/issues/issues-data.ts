import { useLiveQuery } from "@tanstack/react-db"
import { useCallback, useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { api, type TokenGetter } from "@/lib/api"
import { collectionCache, createWorkspaceCollection, useLiveFetch } from "@/lib/live"
import { createSaveQueue } from "@/lib/live/save-queue"
import { workspaceQueryKey } from "@/lib/live/sync"
import { queryClient } from "@/lib/query-client"

const ISSUES_MODEL = "issues"
const STATUSES_MODEL = "statuses"

export type IssueType = "bug" | "task"
export type StatusCategory = "backlog" | "unstarted" | "started" | "completed" | "canceled" | "duplicate"

export const CLOSED_CATEGORIES: readonly StatusCategory[] = ["completed", "canceled", "duplicate"]
export const TITLE_MAX_LENGTH = 255
export const AVATAR_SIZE = 16

export type IssueData = {
    issue_id: string
    project_id: string
    number: number
    type: IssueType
    title: string
    description: string
    status_id: string
    priority: number
    assignee_id: string | null
    delegate_id: string | null
    reporter_id: string
    parent_id: string | null
    epic_id: string | null
    release_id: string | null
    app_ids: string[]
    label_ids: string[]
    created_at: string
    updated_at: string
    deleted_at: string | null
}

export type StatusData = {
    status_id: string
    project_id: string
    name: string
    category: StatusCategory
    sort_order: number
    startedFill?: number
}

export type LateFix = { reason: string | null }

export type IssueInput = {
    title: string
    type: IssueType
    description?: string
    status_id?: string
    priority?: number
    assignee_id?: string | null
    delegate_id?: string | null
    parent_id?: string
    epic_id?: string
    release_id?: string | null
    late_fix?: LateFix
    app_ids?: string[]
    label_ids?: string[]
}

export type IssueChange = Partial<
    Pick<
        IssueData,
        | "title"
        | "description"
        | "type"
        | "status_id"
        | "priority"
        | "assignee_id"
        | "delegate_id"
        | "reporter_id"
        | "label_ids"
        | "parent_id"
        | "epic_id"
        | "release_id"
        | "app_ids"
    >
> & { late_fix?: LateFix }

const projectPath = (slug: string, project_id: string) =>
    `/api/workspaces/${encodeURIComponent(slug)}/projects/${project_id}`

type IssueCollection = ReturnType<typeof createWorkspaceCollection<IssueData>>

export function sendIssueChange(
    slug: string,
    project_id: string,
    getToken: TokenGetter,
    issue_id: string,
    change: IssueChange,
) {
    const path = `${projectPath(slug, project_id)}/issues/${issue_id}`
    const { label_ids, ...fields } = change
    if (!label_ids) return api<IssueData>("PATCH", path, fields, getToken)
    const sendLabels = () => api<IssueData>("PUT", `${path}/labels`, { label_ids }, getToken)
    return Object.keys(fields).length ? api<IssueData>("PATCH", path, fields, getToken).then(sendLabels) : sendLabels()
}

// A release loads apart from its project, which holds only the newest issues.
const issueScope = (project_id: string, release_id?: string) =>
    release_id ? `${project_id}:${release_id}` : project_id

function createIssueCollection(slug: string, project_id: string, getToken: TokenGetter, release_id?: string) {
    const { saveInOrder, isLatestSave } = createSaveQueue<IssueData>()
    const writeInOrder = async (
        issue_id: string,
        send: () => Promise<IssueData>,
        previousReleaseId = issues.get(issue_id)?.release_id,
    ) => {
        const save = saveInOrder(issue_id, send)
        const issue = await save
        if (isLatestSave(issue_id, save)) issues.utils.writeUpsert(issue)
        if (issue.release_id === previousReleaseId) return

        const otherScopes = new Set([undefined, previousReleaseId ?? undefined, issue.release_id ?? undefined])
        otherScopes.delete(release_id)
        for (const scope of otherScopes) writeIssueToScope(slug, issue, scope)
    }
    const issues: IssueCollection = createWorkspaceCollection<IssueData>({
        slug,
        model: ISSUES_MODEL,
        scope: issueScope(project_id, release_id),
        queryFn: () => {
            const filter = release_id ? `?release_id=${release_id}` : ""
            return api<IssueData[]>("GET", `${projectPath(slug, project_id)}/issues${filter}`, undefined, getToken)
        },
        getKey: (issue) => issue.issue_id,
        accepts: (issue) => issue.project_id === project_id,
        onUpdate: async ({ transaction }) => {
            await Promise.all(
                transaction.mutations.map(({ key, changes, original }) =>
                    writeInOrder(
                        key,
                        () => sendIssueChange(slug, project_id, getToken, key, changes),
                        original.release_id,
                    ),
                ),
            )
        },
    })
    return { issues, writeInOrder }
}

function createStatusCollection(slug: string, project_id: string, getToken: TokenGetter) {
    return createWorkspaceCollection<StatusData>({
        slug,
        model: STATUSES_MODEL,
        scope: project_id,
        queryFn: () => api<StatusData[]>("GET", `${projectPath(slug, project_id)}/statuses`, undefined, getToken),
        getKey: (status) => status.status_id,
        accepts: (status) => status.project_id === project_id,
    })
}

const issueCollections = collectionCache((collections: ReturnType<typeof createIssueCollection>) => collections.issues)

function writeIssueToScope(slug: string, issue: IssueData, release_id?: string) {
    const issues = issueCollections.peek(`${slug}:${issueScope(issue.project_id, release_id)}`)?.issues
    if (issues && issues.status !== "idle") issues.utils.writeUpsert(issue)
}
const statusCollections = collectionCache((collection: ReturnType<typeof createStatusCollection>) => collection)

const issueCollectionsFor = (slug: string, project_id: string, getToken: TokenGetter, release_id?: string) =>
    issueCollections(`${slug}:${issueScope(project_id, release_id)}`, () =>
        createIssueCollection(slug, project_id, getToken, release_id),
    )

const statusCollectionFor = (slug: string, project_id: string, getToken: TokenGetter) =>
    statusCollections(`${slug}:${project_id}`, () => createStatusCollection(slug, project_id, getToken))

const CATEGORY_ORDER: StatusCategory[] = ["backlog", "unstarted", "started", "completed", "canceled", "duplicate"]

const NO_PRIORITY_RANK = 5

export const priorityRank = (priority: number) => (priority === 0 ? NO_PRIORITY_RANK : priority)

export function listOrder(issues: readonly IssueData[], statuses: readonly StatusData[]): IssueData[] {
    const statusRank = new Map(statuses.map((status, index) => [status.status_id, index]))
    return [...issues].sort(
        (a, b) =>
            (statusRank.get(a.status_id) ?? 0) - (statusRank.get(b.status_id) ?? 0) ||
            priorityRank(a.priority) - priorityRank(b.priority) ||
            b.updated_at.localeCompare(a.updated_at),
    )
}

type OrderedStatus = Pick<StatusData, "status_id" | "category" | "sort_order">

export const byCategoryThenOrder = (a: OrderedStatus, b: OrderedStatus) =>
    CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category) || a.sort_order - b.sort_order

export const queryErrorOf = (slug: string, project_id: string, model: string, failed: boolean) =>
    failed ? queryClient.getQueryState(workspaceQueryKey(slug, model, project_id))?.error : undefined

export function withStartedFill<Status extends OrderedStatus>(
    statuses: readonly Status[],
): (Status & { startedFill?: number })[] {
    const started = statuses.filter((status) => status.category === "started").sort(byCategoryThenOrder)
    const fills = new Map(
        started.map((status, index) => [
            status.status_id,
            started.length === 1 ? 0.5 : 0.5 + (0.5 * index) / (started.length - 1),
        ]),
    )
    return statuses.map((status) => ({ ...status, startedFill: fills.get(status.status_id) }))
}

export function useProjectStatuses(slug: string, project_id: string) {
    const { getToken } = useAuthAdapter()
    const collection = statusCollectionFor(slug, project_id, getToken)
    const query = useLiveQuery(collection)
    const statuses = useMemo(() => withStartedFill([...query.data].sort(byCategoryThenOrder)), [query.data])

    return {
        statuses,
        isLoading: query.isLoading || query.health?.reloading === true,
        error: queryErrorOf(slug, project_id, STATUSES_MODEL, query.isSyncError || query.isLoadingError),
        // A failed first load keeps the collection in error until reload(), so refetch() is not enough.
        retry: () =>
            void (query.isLoadingError ? collection.reload() : collection.utils.refetch()).catch(() => undefined),
    }
}

export function useCreateIssue(slug: string, project_id: string) {
    const { getToken } = useAuthAdapter()
    return useCallback(
        async ({ label_ids, ...input }: IssueInput) => {
            const path = `${projectPath(slug, project_id)}/issues`
            const created = await api<IssueData>("POST", path, input, getToken)
            const issue = label_ids?.length
                ? await api<IssueData>("PUT", `${path}/${created.issue_id}/labels`, { label_ids }, getToken).catch(
                      () => created,
                  )
                : created
            writeIssueToScope(slug, issue)
            if (issue.release_id) writeIssueToScope(slug, issue, issue.release_id)
            return issue
        },
        [slug, project_id, getToken],
    )
}

export function useProjectIssues(slug: string, project_id: string, release_id?: string) {
    const { getToken } = useAuthAdapter()
    const collections = issueCollectionsFor(slug, project_id, getToken, release_id)
    const issueQuery = useLiveQuery(collections.issues)
    const {
        statuses,
        isLoading: isLoadingStatuses,
        error: statusError,
        retry: retryStatuses,
    } = useProjectStatuses(slug, project_id)

    const actions = useMemo(() => {
        const { issues, writeInOrder } = collections
        const issuePath = (issue_id: string) => `${projectPath(slug, project_id)}/issues/${issue_id}`
        return {
            updateIssue: async (issue_id: string, change: IssueChange) => {
                // A late fix is part of the request, never of the optimistic row.
                if (!issues.has(issue_id) || "title" in change || "description" in change || "late_fix" in change) {
                    await writeInOrder(issue_id, () => sendIssueChange(slug, project_id, getToken, issue_id, change))
                    return
                }
                await issues.update(issue_id, (draft) => void Object.assign(draft, change)).when("settled")
            },
            deleteIssue: (issue_id: string) =>
                writeInOrder(issue_id, () => api<IssueData>("DELETE", issuePath(issue_id), undefined, getToken)),
            restoreIssue: (issue_id: string) =>
                writeInOrder(issue_id, () =>
                    api<IssueData>("POST", `${issuePath(issue_id)}/restore`, undefined, getToken),
                ),
            loadIssueByKey: async (key: string, expectedId?: string) => {
                const issue = await api<IssueData>(
                    "GET",
                    `/api/workspaces/${encodeURIComponent(slug)}/issues/${encodeURIComponent(key)}`,
                    undefined,
                    getToken,
                    { networkOnly: !!expectedId },
                )
                if (
                    issue.project_id !== project_id ||
                    (expectedId && (issue.issue_id !== expectedId || issue.deleted_at))
                )
                    throw new Error("Issue not found")
                issues.utils.writeUpsert(issue)
                return issue
            },
        }
    }, [collections, slug, project_id, getToken])

    const issues = useMemo(() => issueQuery.data.filter((issue) => !issue.deleted_at), [issueQuery.data])

    return {
        issues,
        allIssues: issueQuery.data,
        statuses,
        isLoading: issueQuery.isLoading || issueQuery.health?.reloading === true || isLoadingStatuses,
        error:
            queryErrorOf(
                slug,
                issueScope(project_id, release_id),
                ISSUES_MODEL,
                issueQuery.isSyncError || issueQuery.isLoadingError,
            ) ?? statusError,
        retry: () => {
            retryStatuses()
            const { issues } = collections
            void (issueQuery.isLoadingError ? issues.reload() : issues.utils.refetch()).catch(() => undefined)
        },
        ...actions,
    }
}

type TrackerFilters = { epicId?: string; blocked?: boolean; focusId?: string }

export function useTrackerIssues(slug: string, project_id: string, { epicId, blocked, focusId }: TrackerFilters) {
    const { getToken } = useAuthAdapter()
    const filters = new URLSearchParams()
    if (epicId) filters.set("epic_id", epicId)
    if (blocked) filters.set("blocked", "true")
    if (focusId) filters.set("focus_issue_id", focusId)

    return useLiveFetch(
        slug,
        [ISSUES_MODEL, "issue_relations", STATUSES_MODEL, "epics"],
        filters.size ? `tracker:${project_id}:${filters}` : undefined,
        () => api<IssueData[]>("GET", `${projectPath(slug, project_id)}/issues?${filters}`, undefined, getToken),
    )
}

export function useTrashedIssues(slug: string, project_id: string) {
    const { getToken } = useAuthAdapter()
    const scope = `trashed:${project_id}`
    return useLiveFetch(
        slug,
        ISSUES_MODEL,
        scope,
        () => api<IssueData[]>("GET", `${projectPath(slug, project_id)}/issues?trashed=only`, undefined, getToken),
        {
            ignores: (_, changes) => {
                const queryKey = workspaceQueryKey(slug, ISSUES_MODEL, scope)
                const trashed = queryClient.getQueryData<IssueData[]>(queryKey)
                // A load in flight can bring an issue that the cached trash does not have yet.
                const isLoading = queryClient.isFetching({ queryKey, exact: true }) > 0
                return (
                    !isLoading &&
                    trashed !== undefined &&
                    changes.every(
                        ({ id, data }) => data && !data.deleted_at && !trashed.some((issue) => issue.issue_id === id),
                    )
                )
            },
        },
    )
}

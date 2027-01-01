import type { Hue } from "@denrei/kit/components/app/initial-mark"
import { useLiveQuery } from "@tanstack/react-db"
import { useQuery } from "@tanstack/react-query"
import { useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { type ApiOptions, api, type TokenGetter } from "@/lib/api"
import { collectionCache, createWorkspaceCollection, deleteSynced, useLiveFetch } from "@/lib/live"
import { createSaveQueue } from "@/lib/live/save-queue"
import { workspaceQueryKey } from "@/lib/live/sync"
import { queryClient } from "@/lib/query-client"

const EPICS_MODEL = "epics"

export type EpicState = "planned" | "in_progress" | "done"

export type EpicData = {
    epic_id: string
    project_id: string
    title: string
    description: string
    lead_id: string | null
    start_date: string | null
    target_date: string | null
    hue: Hue
    state: EpicState
    counted_issues: number
    completed_issues: number
    created_at: string
    updated_at: string
    deleted_at?: string | null
}

export type EpicInput = Pick<EpicData, "title" | "hue"> &
    Partial<Pick<EpicData, "description" | "lead_id" | "start_date" | "target_date">>

export type EpicChange = Partial<
    Pick<EpicData, "title" | "description" | "lead_id" | "start_date" | "target_date" | "hue">
>

const epicsPath = (slug: string, project_id: string) =>
    `/api/workspaces/${encodeURIComponent(slug)}/projects/${project_id}/epics`

function createEpicCollection(slug: string, project_id: string, getToken: TokenGetter) {
    const { saveInOrder, isLatestSave } = createSaveQueue<EpicData>()
    const epics: ReturnType<typeof createWorkspaceCollection<EpicData>> = createWorkspaceCollection<EpicData>({
        slug,
        model: EPICS_MODEL,
        scope: project_id,
        queryFn: () => api<EpicData[]>("GET", epicsPath(slug, project_id), undefined, getToken),
        getKey: (epic) => epic.epic_id,
        accepts: (epic) => epic.project_id === project_id,
        onDelete: async ({ transaction }) => {
            await Promise.all(
                transaction.mutations.map(({ key }) =>
                    api("DELETE", `${epicsPath(slug, project_id)}/${key}`, undefined, getToken),
                ),
            )
            deleteSynced(
                epics,
                transaction.mutations.map(({ key }) => key),
            )
        },
    })
    return { epics, saveInOrder, isLatestSave }
}

const epicCollections = collectionCache((collection: ReturnType<typeof createEpicCollection>) => collection.epics)

/** Without `project_ids` it waits until they are known. */
export function useEpicsOfProjects(slug: string, project_ids: readonly string[] | undefined) {
    const { getToken } = useAuthAdapter()
    const query = useQuery({
        queryKey: workspaceQueryKey(slug, EPICS_MODEL, "of-projects", ...(project_ids ?? [])),
        // shortcut: one request for each project, a list of the workspace's epics when there are many projects.
        queryFn: async () => {
            const lists = await Promise.all(
                (project_ids ?? []).map((project_id) =>
                    api<EpicData[]>("GET", epicsPath(slug, project_id), undefined, getToken),
                ),
            )
            return lists.flat()
        },
        enabled: project_ids !== undefined,
    })

    return { epics: query.data, isError: query.isError }
}

export function useProjectEpics(slug: string, project_id: string) {
    const { getToken } = useAuthAdapter()
    const collection = epicCollections(`${slug}:${project_id}`, () => createEpicCollection(slug, project_id, getToken))
    const query = useLiveQuery(collection.epics)

    const epics = useMemo(
        () =>
            [...query.data].sort(
                (a, b) =>
                    (a.target_date ?? "9999-12-31").localeCompare(b.target_date ?? "9999-12-31") ||
                    a.title.localeCompare(b.title),
            ),
        [query.data],
    )
    const actions = useMemo(() => {
        const { epics: epicCollection, saveInOrder, isLatestSave } = collection
        return {
            createEpic: async (input: EpicInput) => {
                const created = await api<EpicData>("POST", epicsPath(slug, project_id), input, getToken)
                epicCollection.utils.writeUpsert(created)
                return created
            },
            reloadEpic: async (epic_id: string, options?: ApiOptions) => {
                const path = `${epicsPath(slug, project_id)}/${epic_id}`
                const epic = await api<EpicData>("GET", path, undefined, getToken, options)
                if (options?.networkOnly || !epicCollection.has(epic_id)) epicCollection.utils.writeUpsert(epic)
                return epic
            },
            updateEpic: async (epic_id: string, change: EpicChange) => {
                const save = saveInOrder(epic_id, () =>
                    api<EpicData>("PATCH", `${epicsPath(slug, project_id)}/${epic_id}`, change, getToken),
                )
                const epic = await save
                if (isLatestSave(epic_id, save)) epicCollection.utils.writeUpsert(epic)
            },
            deleteEpic: (epic_id: string) => epicCollection.delete(epic_id).when("settled"),
            restoreEpic: async (epic_id: string) =>
                epicCollection.utils.writeUpsert(
                    await api<EpicData>(
                        "POST",
                        `${epicsPath(slug, project_id)}/${epic_id}/restore`,
                        undefined,
                        getToken,
                    ),
                ),
        }
    }, [collection, slug, project_id, getToken])

    return {
        epics,
        isLoading: query.isLoading,
        error:
            query.isSyncError || query.isLoadingError
                ? queryClient.getQueryState(workspaceQueryKey(slug, EPICS_MODEL, project_id))?.error
                : undefined,
        retry: () => void collection.epics.utils.refetch(),
        ...actions,
    }
}

export function useTrashedEpics(slug: string, project_id: string) {
    const { getToken } = useAuthAdapter()
    return useLiveFetch(slug, EPICS_MODEL, `trashed:${project_id}`, () =>
        api<EpicData[]>("GET", `${epicsPath(slug, project_id)}?trashed=only`, undefined, getToken),
    )
}

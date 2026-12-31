import { HUES, type Hue } from "@denrei/kit/components/app/initial-mark"
import type { LabelOption } from "@denrei/kit/components/app/pickers"
import { toast } from "@denrei/kit/components/ui/toast"
import { useLiveQuery } from "@tanstack/react-db"
import { useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { api, type TokenGetter } from "@/lib/api"
import { collectionCache, createWorkspaceCollection, useLiveFetch } from "@/lib/live"
import { workspaceQueryKey } from "@/lib/live/sync"
import { queryClient } from "@/lib/query-client"

const LABELS_MODEL = "labels"

export type WorkspaceLabel = {
    label_id: string
    project_id: string | null
    name: string
    hue: Hue
    group_name: string | null
    description: string
    archived_at: string | null
    deleted_at?: string | null
}

export type LabelInput = Pick<WorkspaceLabel, "name" | "hue" | "group_name" | "description">
export type LabelChange = Partial<LabelInput & Pick<WorkspaceLabel, "archived_at">>

type LabelCollection = ReturnType<typeof createWorkspaceCollection<WorkspaceLabel>>

const labelsPath = (slug: string) => `/api/workspaces/${encodeURIComponent(slug)}/labels`

function createLabelCollection(slug: string, getToken: TokenGetter) {
    const labels: LabelCollection = createWorkspaceCollection<WorkspaceLabel>({
        slug,
        model: LABELS_MODEL,
        queryFn: () => api<WorkspaceLabel[]>("GET", labelsPath(slug), undefined, getToken),
        getKey: (label) => label.label_id,
        onUpdate: async ({ transaction }) => {
            await Promise.all(
                transaction.mutations.map(async ({ key, changes: { archived_at, ...change } }) => {
                    const body = archived_at === undefined ? change : { ...change, archived: archived_at !== null }
                    labels.utils.writeUpsert(
                        await api<WorkspaceLabel>("PATCH", `${labelsPath(slug)}/${key}`, body, getToken),
                    )
                }),
            )
        },
    })
    return labels
}

const labelCollections = collectionCache((collection: ReturnType<typeof createLabelCollection>) => collection)

export function useWorkspaceLabels(slug: string): WorkspaceLabel[] {
    const { getToken } = useAuthAdapter()
    const query = useLiveQuery(labelCollections(slug, () => createLabelCollection(slug, getToken)))
    return useMemo(() => [...query.data].sort((a, b) => a.name.localeCompare(b.name)), [query.data])
}

export function useLabelSettings(slug: string, project_id: string | null) {
    const { getToken } = useAuthAdapter()
    const collection = labelCollections(slug, () => createLabelCollection(slug, getToken))
    const query = useLiveQuery(collection)

    const scoped = useMemo(() => {
        const byName = [...query.data].sort((a, b) => a.name.localeCompare(b.name))
        const labels = byName.filter((label) => label.project_id === project_id)
        return {
            labels,
            groups: [...new Set(labels.flatMap((label) => label.group_name ?? []))].sort((a, b) => a.localeCompare(b)),
            mergeTargets: byName.filter(
                (label) => !label.archived_at && (label.project_id === null || label.project_id === project_id),
            ),
        }
    }, [query.data, project_id])
    const actions = useMemo(
        () => ({
            createLabel: async (input: LabelInput) =>
                collection.utils.writeUpsert(
                    await api<WorkspaceLabel>("POST", labelsPath(slug), { ...input, project_id }, getToken),
                ),
            updateLabel: (label_id: string, change: LabelChange) =>
                collection.update(label_id, (draft) => void Object.assign(draft, change)).when("settled"),
            mergeLabel: async (label_id: string, into_label_id: string) => {
                await api("POST", `${labelsPath(slug)}/${label_id}/merge`, { into_label_id }, getToken)
                if (collection.has(label_id)) collection.utils.writeDelete(label_id)
            },
            deleteLabel: async (label_id: string) => {
                await api("DELETE", `${labelsPath(slug)}/${label_id}`, undefined, getToken)
                if (collection.has(label_id)) collection.utils.writeDelete(label_id)
            },
            restoreLabel: async (label_id: string) =>
                collection.utils.writeUpsert(
                    await api<WorkspaceLabel>("POST", `${labelsPath(slug)}/${label_id}/restore`, undefined, getToken),
                ),
        }),
        [collection, slug, project_id, getToken],
    )

    return {
        ...scoped,
        isLoading: query.isLoading,
        error:
            query.isSyncError || query.isLoadingError
                ? queryClient.getQueryState(workspaceQueryKey(slug, LABELS_MODEL))?.error
                : undefined,
        ...actions,
    }
}

export function useTrashedLabels(slug: string, project_id: string | null, isShown: boolean) {
    const { getToken } = useAuthAdapter()
    const query = useLiveFetch(slug, LABELS_MODEL, isShown ? "trashed" : undefined, () =>
        api<WorkspaceLabel[]>("GET", `${labelsPath(slug)}?trashed=only`, undefined, getToken),
    )
    const labels = useMemo(
        () => query.data?.filter((label) => label.deleted_at && label.project_id === project_id) ?? [],
        [query.data, project_id],
    )
    return { labels, isLoading: query.isLoading, error: query.error, retry: () => void query.refetch() }
}

export function offeredLabels(labels: readonly WorkspaceLabel[], project_id: string): LabelOption[] {
    return labels
        .filter((label) => !label.archived_at && (label.project_id === null || label.project_id === project_id))
        .map((label) => ({ ...label, group: label.group_name ?? undefined }))
}

export const projectLabels = (labels: readonly WorkspaceLabel[], project_id: string) =>
    labels.filter((label) => label.project_id === null || label.project_id === project_id)

export const labelMap = (labels: readonly WorkspaceLabel[]) => new Map(labels.map((label) => [label.label_id, label]))

export function labelsOf(
    label_ids: readonly string[],
    labelById: ReadonlyMap<string, WorkspaceLabel>,
): WorkspaceLabel[] {
    return label_ids.flatMap((label_id) => labelById.get(label_id) ?? []).sort((a, b) => a.name.localeCompare(b.name))
}

export function useCreateLabel(
    workspace: string | undefined,
    labels: readonly LabelOption[],
    label_ids: readonly string[],
    onChange: (label_ids: string[]) => void,
) {
    const { getToken } = useAuthAdapter()
    if (workspace === undefined) return undefined
    return async (name: string) => {
        const used = new Set(labels.map((label) => label.hue))
        const hue = HUES.find((candidate) => !used.has(candidate)) ?? HUES[0]
        try {
            const created = await api<WorkspaceLabel>("POST", labelsPath(workspace), { name, hue }, getToken)
            labelCollections(workspace, () => createLabelCollection(workspace, getToken)).utils.writeUpsert(created)
            onChange([...label_ids, created.label_id])
        } catch (error) {
            toast.add({ title: error instanceof Error ? error.message : "Something went wrong", type: "error" })
            throw error
        }
    }
}

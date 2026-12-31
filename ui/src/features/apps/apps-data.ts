import { useLiveQuery } from "@tanstack/react-db"
import { useQueryClient } from "@tanstack/react-query"
import { useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { api, type TokenGetter } from "@/lib/api"
import { collectionCache, createWorkspaceCollection, useLiveFetch } from "@/lib/live"
import { workspaceQueryKey } from "@/lib/live/sync"
import { queryClient } from "@/lib/query-client"
import type { AppData } from "./AppsSection"
import type { SetVersionInput } from "./app-dialogs"
import type { DeliveryPreset } from "./DeliveryPresetField"

const APPS_MODEL = "apps"

export type AppView = AppData & { project_id: string; created_at: string; updated_at: string }

export type AppVersionView = {
    app_version_id: string
    version: string
    released_on: string
    release: string | null
    actor_id: string
    on_behalf_of: string | null
    created_at: string
}

const appsPath = (slug: string, project_id: string) =>
    `/api/workspaces/${encodeURIComponent(slug)}/projects/${project_id}/apps`

const versionsScope = (app_id: string) => `versions:${app_id}`

const versionsKey = (slug: string, app_id: string) => workspaceQueryKey(slug, APPS_MODEL, versionsScope(app_id))

function createAppCollection(slug: string, project_id: string, getToken: TokenGetter) {
    const apps: ReturnType<typeof createWorkspaceCollection<AppView>> = createWorkspaceCollection<AppView>({
        slug,
        model: APPS_MODEL,
        scope: project_id,
        queryFn: () => api<AppView[]>("GET", appsPath(slug, project_id), undefined, getToken),
        getKey: (app) => app.app_id,
        accepts: (app) => app.project_id === project_id,
        onUpdate: async ({ transaction }) => {
            await Promise.all(
                transaction.mutations.map(async ({ key, changes: { name } }) =>
                    apps.utils.writeUpsert(
                        await api<AppView>("PATCH", `${appsPath(slug, project_id)}/${key}`, { name }, getToken),
                    ),
                ),
            )
        },
    })
    return apps
}

const appCollections = collectionCache((collection: ReturnType<typeof createAppCollection>) => collection)

export function useProjectApps(slug: string, project_id: string) {
    const { getToken } = useAuthAdapter()
    const client = useQueryClient()
    const collection = appCollections(`${slug}:${project_id}`, () => createAppCollection(slug, project_id, getToken))
    const query = useLiveQuery(collection)

    const apps = useMemo(() => [...query.data].sort((a, b) => a.name.localeCompare(b.name)), [query.data])
    const actions = useMemo(
        () => ({
            createApp: async (name: string, delivery_preset: DeliveryPreset) => {
                const input = { name, delivery_preset }
                const created = await api<AppView>("POST", appsPath(slug, project_id), input, getToken)
                collection.utils.writeUpsert(created)
                return created
            },
            renameApp: (app_id: string, name: string) =>
                collection.update(app_id, (draft) => void Object.assign(draft, { name })).when("settled"),
            setAppVersion: async (app_id: string, input: SetVersionInput) => {
                const path = `${appsPath(slug, project_id)}/${app_id}/versions`
                collection.utils.writeUpsert(await api<AppView>("POST", path, input, getToken))
                await client.invalidateQueries({ queryKey: versionsKey(slug, app_id) })
            },
        }),
        [collection, client, slug, project_id, getToken],
    )

    return {
        apps,
        isLoading: query.isLoading,
        error:
            query.isSyncError || query.isLoadingError
                ? queryClient.getQueryState(workspaceQueryKey(slug, APPS_MODEL, project_id))?.error
                : undefined,
        // A failed first load keeps the collection in error until reload(), so refetch() is not enough.
        retry: () =>
            void (query.isLoadingError ? collection.reload() : collection.utils.refetch()).catch(() => undefined),
        ...actions,
    }
}

export function useAppVersions(slug: string, project_id: string, app_id: string) {
    const { getToken } = useAuthAdapter()
    // A rename of a release changes the labels in the history.
    const query = useLiveFetch(slug, [APPS_MODEL, "releases"], versionsScope(app_id), () =>
        api<AppVersionView[]>("GET", `${appsPath(slug, project_id)}/${app_id}/versions`, undefined, getToken),
    )
    return {
        versions: query.data ?? [],
        isLoading: query.isLoading,
        error: query.error,
        retry: () => void query.refetch(),
    }
}

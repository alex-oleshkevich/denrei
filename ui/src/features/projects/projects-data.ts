import type { Hue } from "@denrei/kit/components/app/initial-mark"
import { createTransaction, useLiveQuery } from "@tanstack/react-db"
import { useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { api, type TokenGetter } from "@/lib/api"
import { createWorkspaceCollection, liveSync } from "@/lib/live"
import { createSaveQueue } from "@/lib/live/save-queue"
import { workspaceQueryKey } from "@/lib/live/sync"
import { queryClient } from "@/lib/query-client"

const PROJECTS_MODEL = "projects"

export type VersionScheme = "none" | "semver" | "calver"

export type ProjectRepository = { repository_id: string; path: string }

export type ProjectData = {
    project_id: string
    key: string
    name: string
    hue: Hue
    close_on_merge: boolean
    require_passed_criteria: boolean
    wake_on_ci_errors: boolean
    wake_on_reviews: boolean
    version_scheme: VersionScheme
    calver_format: string
    repositories: ProjectRepository[]
}
export type ProjectInput = Pick<ProjectData, "name" | "key" | "hue">
export type ProjectChange = Partial<ProjectInput & Pick<ProjectData, "version_scheme" | "calver_format">>

type ProjectCollection = ReturnType<typeof createProjectCollection>

const projectsPath = (slug: string) => `/api/workspaces/${encodeURIComponent(slug)}/projects`

export function createProjectCollection(slug: string, getToken: TokenGetter) {
    const { saveInOrder, isLatestSave } = createSaveQueue<ProjectData>()
    const collection: ReturnType<typeof createWorkspaceCollection<ProjectData>> = createWorkspaceCollection({
        slug,
        model: PROJECTS_MODEL,
        queryFn: () => api<ProjectData[]>("GET", projectsPath(slug), undefined, getToken),
        getKey: (project: ProjectData) => project.project_id,
        onUpdate: async ({ transaction }) => {
            await Promise.all(
                transaction.mutations.map(async ({ key, changes }) => {
                    const save = saveInOrder(key, () =>
                        api<ProjectData>("PATCH", `${projectsPath(slug)}/${key}`, changes, getToken),
                    )
                    const project = await save
                    if (isLatestSave(key, save)) collection.utils.writeUpsert(project)
                }),
            )
        },
    })

    // A deleted project takes rows of other projects with it; the collections that hold them cannot see which.
    const stopWatching = liveSync.register(
        slug,
        PROJECTS_MODEL,
        {
            queryKey: workspaceQueryKey(slug, PROJECTS_MODEL),
            apply: async (changes) => {
                if (changes.some((change) => change.action === "D"))
                    void queryClient.invalidateQueries({ queryKey: workspaceQueryKey(slug) })
            },
        },
        "deleted",
    )
    collection.on("status:cleaned-up", stopWatching)

    return collection
}

const cache = new Map<string, ProjectCollection>()

function collectionFor(slug: string, getToken: TokenGetter): ProjectCollection {
    const cached = cache.get(slug)
    if (cached) return cached

    const collection = createProjectCollection(slug, getToken)
    collection.on("status:cleaned-up", () => cache.delete(slug))
    cache.set(slug, collection)
    return collection
}

export function useWorkspaceProjects(slug: string) {
    const { getToken } = useAuthAdapter()
    const collection = collectionFor(slug, getToken)
    const query = useLiveQuery(collection)

    const projects = useMemo(() => [...query.data].sort((a, b) => a.name.localeCompare(b.name)), [query.data])
    const actions = useMemo(() => {
        const save = (project: ProjectData) => {
            collection.utils.writeUpsert(project)
            return project
        }
        return {
            createProject: async (input: ProjectInput) =>
                save(await api<ProjectData>("POST", projectsPath(slug), input, getToken)),
            updateProject: async (project_id: string, change: ProjectChange) =>
                save(await api<ProjectData>("PATCH", `${projectsPath(slug)}/${project_id}`, change, getToken)),
            setCloseOnMerge: (project_id: string, close_on_merge: boolean) =>
                collection.update(project_id, (draft) => void Object.assign(draft, { close_on_merge })).when("settled"),
            setRequirePassedCriteria: (project_id: string, require_passed_criteria: boolean) =>
                collection
                    .update(project_id, (draft) => void Object.assign(draft, { require_passed_criteria }))
                    .when("settled"),
            setWakeOnCiErrors: (project_id: string, wake_on_ci_errors: boolean) =>
                collection
                    .update(project_id, (draft) => void Object.assign(draft, { wake_on_ci_errors }))
                    .when("settled"),
            setWakeOnReviews: (project_id: string, wake_on_reviews: boolean) =>
                collection
                    .update(project_id, (draft) => void Object.assign(draft, { wake_on_reviews }))
                    .when("settled"),
            addRepository: async (project_id: string, link: { code_host_id: string; host_repository_id: number }) =>
                save(
                    await api<ProjectData>("POST", `${projectsPath(slug)}/${project_id}/repositories`, link, getToken),
                ),
            removeRepository: (project_id: string, repository_id: string) => {
                const path = `${projectsPath(slug)}/${project_id}/repositories/${repository_id}`
                const transaction = createTransaction({
                    mutationFn: async () => {
                        await api<void>("DELETE", path, undefined, getToken)
                        await collection.utils.refetch()
                    },
                })
                transaction.mutate(() =>
                    collection.update(project_id, (draft) => {
                        draft.repositories = draft.repositories.filter((row) => row.repository_id !== repository_id)
                    }),
                )
                return transaction.when("settled")
            },
            deleteProject: (project_id: string) =>
                api<void>("DELETE", `${projectsPath(slug)}/${project_id}`, undefined, getToken),
        }
    }, [collection, slug, getToken])

    return {
        projects,
        isLoading: query.isLoading,
        error:
            query.isSyncError || query.isLoadingError
                ? queryClient.getQueryState(workspaceQueryKey(slug, PROJECTS_MODEL))?.error
                : undefined,
        ...actions,
    }
}

import type { Hue } from "@denrei/kit/components/app/initial-mark"
import { useQueryClient } from "@tanstack/react-query"
import { useMemo, useRef } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { ApiError, api } from "@/lib/api"
import { useLiveFetch } from "@/lib/live"
import { workspaceQueryKey } from "@/lib/live/sync"
import { movedPages, type PageMove } from "./page-tree"

const PAGES_MODEL = "pages"
const WIKI_HOME = "wiki"
const MAX_RETRIES = 3

export type PageSummaryData = {
    page_id: string
    project_id: string | null
    home: string
    parent_id: string | null
    sort_order: number
    title: string
    icon: string | null
    author_id: string
    created_at: string
    updated_at: string
    deleted_at: string | null
}

export type PageEpicData = { epic_id: string; project_id: string; home: string; title: string; hue: Hue }

export type PageCrumbData = { page_id: string; title: string; icon: string | null }

export type PageDetailData = PageSummaryData & {
    body: string
    discardable: boolean
    full_width: boolean
    epics: PageEpicData[]
    ancestors: PageCrumbData[]
    children: PageCrumbData[]
}

type PageDetailWire = Omit<PageDetailData, "body"> & { body: string | null }

export type PageChange = Partial<{
    title: string
    icon: string | null
    project_id: string | null
    parent_id: string | null
    after_page_id: string | null
    full_width: boolean
}>

const pagesPath = (slug: string) => `/api/workspaces/${encodeURIComponent(slug)}/pages`

export const pageQueryKey = (slug: string, scope: string) => workspaceQueryKey(slug, PAGES_MODEL, scope)

export function usePage(workspace: string, page_id: string) {
    const { getToken } = useAuthAdapter()
    const queryClient = useQueryClient()
    const openedAt = useRef(Date.now())
    const query = useLiveFetch(
        workspace,
        [PAGES_MODEL, "epic_pages", "epics"],
        page_id,
        async () => {
            // The open page's text comes from the shared document, so a refetch leaves out the saved body.
            // A cached body may be old, so the first fetch of each opening takes the saved one.
            const key = pageQueryKey(workspace, page_id)
            const hasBody = (queryClient.getQueryState(key)?.dataUpdatedAt ?? 0) > openedAt.current
            const url = `${pagesPath(workspace)}/${page_id}${hasBody ? "?skip_body=true" : ""}`
            const wire = await api<PageDetailWire>("GET", url, undefined, getToken)
            const cached = queryClient.getQueryData<PageDetailData>(key)
            return { ...wire, body: wire.body ?? cached?.body ?? "" }
        },
        { retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < MAX_RETRIES },
    )
    return { page: query.data, isLoading: query.isLoading, error: query.error ?? undefined }
}

export function useHomePages(workspace: string, project_id: string | null, trashed: boolean, enabled = true) {
    const { getToken } = useAuthAdapter()
    const params = new URLSearchParams({ trashed: String(trashed) })
    if (project_id) params.set("project_id", project_id)
    const query = useLiveFetch(
        workspace,
        PAGES_MODEL,
        enabled ? `list:${project_id ?? WIKI_HOME}:${trashed}` : undefined,
        () => api<PageSummaryData[]>("GET", `${pagesPath(workspace)}?${params}`, undefined, getToken),
    )
    return {
        pages: query.data ?? [],
        isLoading: query.isLoading,
        error: query.error ?? undefined,
        retry: () => void query.refetch(),
    }
}

export function useMovePage(workspace: string, project_id: string | null) {
    const queryClient = useQueryClient()
    const { updatePage } = usePageActions(workspace)
    const listKey = pageQueryKey(workspace, `list:${project_id ?? WIKI_HOME}:false`)

    return async (page_id: string, move: PageMove) => {
        const before = queryClient.getQueryData<PageSummaryData[]>(listKey)
        queryClient.setQueryData<PageSummaryData[]>(listKey, (pages) => pages && movedPages(pages, page_id, move))
        try {
            await updatePage(page_id, move)
        } catch (failure) {
            queryClient.setQueryData(listKey, before)
            throw failure
        }
    }
}

const NO_PAGES: PageSummaryData[] = []

export function useFavoritePages(workspace: string): PageSummaryData[] {
    const { getToken } = useAuthAdapter()
    const query = useLiveFetch(workspace, [PAGES_MODEL, "page_favorites"], "favorites", () =>
        api<PageSummaryData[]>(
            "GET",
            `/api/workspaces/${encodeURIComponent(workspace)}/favorites`,
            undefined,
            getToken,
        ),
    )
    return query.data ?? NO_PAGES
}

export function usePageActions(workspace: string) {
    const { getToken } = useAuthAdapter()
    const queryClient = useQueryClient()
    const lastToken = useRef<string | null>(null)

    return useMemo(() => {
        const path = pagesPath(workspace)
        const cachingToken = async () => {
            lastToken.current = await getToken()
            return lastToken.current
        }
        const send = <T>(method: Parameters<typeof api>[0], url: string, body?: unknown) =>
            api<T>(method, url, body, cachingToken)

        return {
            createPage: (project_id: string | null, parent_id?: string) =>
                send<PageDetailData>("POST", path, { project_id, parent_id }),
            updatePage: async (page_id: string, change: PageChange) => {
                const page = await send<PageDetailData>("PATCH", `${path}/${page_id}`, change)
                queryClient.setQueryData(pageQueryKey(workspace, page_id), page)
                if (page.parent_id) {
                    queryClient.setQueryData<PageDetailData>(
                        pageQueryKey(workspace, page.parent_id),
                        (parent) =>
                            parent && {
                                ...parent,
                                children: parent.children.map((child) =>
                                    child.page_id === page_id
                                        ? { ...child, title: page.title, icon: page.icon }
                                        : child,
                                ),
                            },
                    )
                }
                return page
            },
            duplicatePage: (page_id: string) => send<PageDetailData>("POST", `${path}/${page_id}/duplicate`),
            trashPage: (page_id: string) => send<void>("DELETE", `${path}/${page_id}`),
            restorePage: async (page_id: string) =>
                void (await send<PageDetailData>("POST", `${path}/${page_id}/restore`)),
            deleteForever: (page_id: string) => send<void>("DELETE", `${path}/${page_id}/forever`),
            discardPage: (page_id: string, keepalive = false) =>
                keepalive
                    ? api<void>("POST", `${path}/${page_id}/discard`, undefined, async () => lastToken.current, {
                          keepalive: true,
                      })
                    : send<void>("POST", `${path}/${page_id}/discard`),
            setFavorite: (page_id: string, is_favorite: boolean) =>
                send<void>(is_favorite ? "PUT" : "DELETE", `${path}/${page_id}/favorite`),
        }
    }, [workspace, getToken, queryClient])
}

export function usePageSearch(workspace: string, query: string | null) {
    const { getToken } = useAuthAdapter()
    const { data } = useLiveFetch(
        workspace,
        PAGES_MODEL,
        `search:${query}`,
        () =>
            query === null
                ? Promise.resolve([])
                : api<PageSummaryData[]>(
                      "GET",
                      `${pagesPath(workspace)}/search?q=${encodeURIComponent(query)}`,
                      undefined,
                      getToken,
                  ),
        { keepPrevious: true },
    )
    return data ?? []
}

export function useEpicPages(workspace: string, project_id: string, epic_id: string, enabled = true) {
    const { getToken } = useAuthAdapter()
    const path = `/api/workspaces/${encodeURIComponent(workspace)}/projects/${project_id}/epics/${epic_id}/pages`
    const scope = enabled ? `epic-pages:${epic_id}` : undefined
    const query = useLiveFetch(workspace, ["epic_pages", PAGES_MODEL], scope, () =>
        api<PageSummaryData[]>("GET", path, undefined, getToken),
    )
    const change = async (method: "PUT" | "DELETE", page_id: string) => {
        await api<void>(method, `${path}/${page_id}`, undefined, getToken)
        await query.refetch()
    }
    return {
        pages: query.data,
        attach: (page_id: string) => change("PUT", page_id),
        detach: (page_id: string) => change("DELETE", page_id),
    }
}

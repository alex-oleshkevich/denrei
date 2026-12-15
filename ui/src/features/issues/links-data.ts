import type { ReferenceItem, ReferenceSource } from "@denrei/editor"
import { useEffect, useMemo, useRef } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { api, type TokenGetter } from "@/lib/api"
import { useLiveFetch } from "@/lib/live"

export const SEARCH_DEBOUNCE_MS = 150
const TARGET_BATCH_WINDOW_MS = 10
const TARGETS_PER_REQUEST = 200
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type LinkTarget = {
    id: string
    kind: "page" | "epic"
    title: string
    home: string
    state: "live" | "trashed"
}

export type LinkedPage = { page_id: string; title: string; icon: string | null; home: string }
export type LinkedIssue = { issue_id: string; key: string; title: string }
export type LinkedEpic = { epic_id: string; title: string; home: string }
export type LinkedFrom = { pages: LinkedPage[]; issues: LinkedIssue[]; epics: LinkedEpic[] }

type TargetBatch = { ids: Set<string>; targets: Promise<LinkTarget[]> }

const openBatches = new Map<string, TargetBatch>()

function loadLinkTarget(workspace: string, id: string, getToken: TokenGetter): Promise<LinkTarget | null> {
    if (!UUID_PATTERN.test(id)) return Promise.resolve(null)
    let batch = openBatches.get(workspace)
    if (!batch) {
        const ids = new Set<string>()
        const targets = new Promise<LinkTarget[]>((resolve, reject) => {
            window.setTimeout(() => {
                if (openBatches.get(workspace)?.ids === ids) openBatches.delete(workspace)
                api<LinkTarget[]>(
                    "GET",
                    `/api/workspaces/${encodeURIComponent(workspace)}/link-targets?ids=${[...ids].join(",")}`,
                    undefined,
                    getToken,
                ).then(resolve, reject)
            }, TARGET_BATCH_WINDOW_MS)
        })
        batch = { ids, targets }
        openBatches.set(workspace, batch)
    }
    batch.ids.add(id)
    if (batch.ids.size >= TARGETS_PER_REQUEST) openBatches.delete(workspace)

    return batch.targets.then((targets) => targets.find((target) => target.id === id) ?? null)
}

export function useLinkTarget(workspace: string, id: string) {
    const { getToken } = useAuthAdapter()
    const { data, isLoading } = useLiveFetch(workspace, ["pages", "epics"], `link-target:${id}`, () =>
        loadLinkTarget(workspace, id, getToken),
    )
    return { target: data ?? undefined, isLoading }
}

export function useLinkedFrom(workspace: string, path: string, scope: string) {
    const { getToken } = useAuthAdapter()
    const { data } = useLiveFetch(workspace, ["pages", "issues", "epics", "comments"], scope, () =>
        api<LinkedFrom>("GET", `/api/workspaces/${encodeURIComponent(workspace)}/${path}`, undefined, getToken),
    )
    return data
}

const toSuggestion = ({ id, kind, title, home }: LinkTarget): ReferenceItem => ({ kind, id, label: title, hint: home })

export function useLinkSearchSource(workspace: string): ReferenceSource {
    const { getToken } = useAuthAdapter()
    const pending = useRef<{ timer?: number; supersede?: () => void; latest: number }>({ latest: 0 })
    useEffect(
        () => () => {
            window.clearTimeout(pending.current.timer)
            pending.current.supersede?.()
        },
        [],
    )
    return useMemo(() => {
        const state = pending.current
        return {
            trigger: "[[",
            label: "Link a page or epic",
            empty: "No pages or epics found",
            allowSpaces: true,
            search: (query) =>
                new Promise<readonly ReferenceItem[]>((resolve) => {
                    window.clearTimeout(state.timer)
                    state.supersede?.()
                    state.supersede = () => resolve([])
                    const request = ++state.latest
                    state.timer = window.setTimeout(() => {
                        state.supersede = undefined
                        api<LinkTarget[]>(
                            "GET",
                            `/api/workspaces/${encodeURIComponent(workspace)}/link-targets/search?q=${encodeURIComponent(query)}`,
                            undefined,
                            getToken,
                        ).then(
                            (targets) => resolve(request === state.latest ? targets.map(toSuggestion) : []),
                            () => resolve([]),
                        )
                    }, SEARCH_DEBOUNCE_MS)
                }),
        }
    }, [workspace, getToken])
}

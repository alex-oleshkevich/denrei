import type { ReferenceRowKind } from "@denrei/kit/components/app/reference-row"
import { toast } from "@denrei/kit/components/ui/toast"
import { useQueries, useQueryClient } from "@tanstack/react-query"
import { useMemo, useState } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { api } from "@/lib/api"
import { useLiveFetch } from "@/lib/live"
import { workspaceQueryKey } from "@/lib/live/sync"
import { useFileTransfer } from "@/lib/uploads"
import { reportIssueError } from "./issue-format"

const FILE_LINK_STALE_MS = 30 * 60 * 1000

export type ReferenceData = {
    reference_id: string
    file_id: string | null
    url: string | null
    name: string
    kind: ReferenceRowKind
    summary: string
    added_by: string
    /** It belongs to the project of a plan, so it is not changed from the plan. */
    is_inherited?: boolean
}

export type ReferenceItem = ReferenceData & { href: string | undefined }

type ReferencesResponse = { references: ReferenceData[] }

export type ReferenceChange = Partial<Pick<ReferenceData, "name" | "summary">>

/** The files and links of one issue or plan. Without a `target_id` nothing is loaded yet. */
export function useReferences(workspace: string, path: string, target_id: string | undefined) {
    const { getToken } = useAuthAdapter()
    const queryClient = useQueryClient()
    const { upload, resolveFile } = useFileTransfer(workspace)
    const { data, isLoading, isError, refetch } = useLiveFetch(workspace, "references", target_id, () =>
        api<ReferencesResponse>("GET", path, undefined, getToken),
    )
    const references = useMemo(() => data?.references ?? [], [data])

    const links = useQueries({
        queries: references.flatMap(({ file_id }) =>
            file_id
                ? [
                      {
                          queryKey: workspaceQueryKey(workspace, "reference-file", file_id),
                          queryFn: async () => (await resolveFile(file_id))?.url ?? null,
                          staleTime: FILE_LINK_STALE_MS,
                      },
                  ]
                : [],
        ),
    })
    const items = useMemo<ReferenceItem[]>(() => {
        const urls = new Map(
            references
                .flatMap(({ file_id }) => (file_id ? [file_id] : []))
                .map((id, index) => [id, links[index]?.data]),
        )
        return references.map((reference) => ({
            ...reference,
            href: reference.url ?? (reference.file_id ? (urls.get(reference.file_id) ?? undefined) : undefined),
        }))
    }, [references, links])

    const actions = useMemo(() => {
        const queryKey = workspaceQueryKey(workspace, "references", target_id ?? "")
        const refresh = () => queryClient.invalidateQueries({ queryKey })
        const attempt = (work: Promise<unknown>, putBack?: () => void) =>
            work.then(refresh, (failure) => {
                putBack?.()
                reportIssueError(failure)
                void refresh()
            })
        /** Shows a change before it is saved. The result puts back what was there. */
        const show = (next: (references: ReferenceData[]) => ReferenceData[]) => {
            void queryClient.cancelQueries({ queryKey, exact: true })
            const before = queryClient.getQueryData<ReferencesResponse>(queryKey)
            queryClient.setQueryData<ReferencesResponse>(
                queryKey,
                (shown) => shown && { ...shown, references: next(shown.references) },
            )
            return () => void queryClient.setQueryData(queryKey, before)
        }
        const create = (body: object) => api<ReferenceData>("POST", path, body, getToken)
        const patch = (reference_id: string, change: ReferenceChange) =>
            api("PATCH", `${path}/${reference_id}`, change, getToken)

        const restore = async ({ file_id, url, name, summary }: ReferenceData) => {
            const { reference_id } = await create(file_id ? { file_id, name } : { url, name })
            if (summary) await patch(reference_id, { summary }).catch((failure) => reportIssueError(failure))
        }

        return {
            /** Rejects when the upload fails, so the caller can say why. */
            addFile: async (file: File) => {
                const { file_id } = await upload(file)
                await create({ file_id })
                await refresh()
            },
            addLink: (link: { url: string; name: string }) => attempt(create(link)),
            change: (reference_id: string, change: ReferenceChange) => {
                const putBack = show((shown) =>
                    shown.map((item) => (item.reference_id === reference_id ? { ...item, ...change } : item)),
                )
                return attempt(patch(reference_id, change), putBack)
            },
            remove: async (reference: ReferenceData, onUndo?: () => void) => {
                const putBack = show((shown) => shown.filter((item) => item.reference_id !== reference.reference_id))
                try {
                    await api("DELETE", `${path}/${reference.reference_id}`, undefined, getToken)
                    toast.add({
                        title: `Removed ${reference.name}`,
                        actionProps: {
                            children: "Undo",
                            onClick: () => {
                                onUndo?.()
                                void attempt(restore(reference))
                            },
                        },
                    })
                } catch (failure) {
                    putBack()
                    reportIssueError(failure)
                }
                void refresh()
            },
        }
    }, [queryClient, workspace, target_id, path, getToken, upload])

    return { items, isLoading, hasError: isError && !data, retry: () => void refetch(), ...actions }
}

export function useIssueReferences(workspace: string, projectId: string, issueId: string | undefined) {
    const path = `/api/workspaces/${encodeURIComponent(workspace)}/projects/${projectId}/issues/${issueId}/references`
    const { addFile, change, ...references } = useReferences(workspace, path, issueId)
    const [uploadCount, setUploadCount] = useState(0)

    const actions = useMemo(
        () => ({
            addFiles: async (files: readonly File[]) => {
                setUploadCount((count) => count + files.length)
                await Promise.all(
                    files.map((file) =>
                        addFile(file)
                            .catch((failure) => reportIssueError(failure))
                            .finally(() => setUploadCount((count) => count - 1)),
                    ),
                )
            },
            setSummary: (reference_id: string, summary: string) => change(reference_id, { summary }),
        }),
        [addFile, change],
    )

    return { ...references, isUploading: uploadCount > 0, ...actions }
}

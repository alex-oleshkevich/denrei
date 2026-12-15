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
}

export type ReferenceItem = ReferenceData & { href: string | undefined }

type ReferencesResponse = { issue_id: string; references: ReferenceData[] }

export function useIssueReferences(workspace: string, projectId: string, issueId: string | undefined) {
    const { getToken } = useAuthAdapter()
    const queryClient = useQueryClient()
    const { upload, resolveFile } = useFileTransfer(workspace)
    const path = `/api/workspaces/${encodeURIComponent(workspace)}/projects/${projectId}/issues/${issueId}/references`
    const { data, isLoading, isError, refetch } = useLiveFetch(workspace, "references", issueId, () =>
        api<ReferencesResponse>("GET", path, undefined, getToken),
    )
    const [uploadCount, setUploadCount] = useState(0)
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
        const refresh = () =>
            queryClient.invalidateQueries({ queryKey: workspaceQueryKey(workspace, "references", issueId ?? "") })
        const attempt = (work: Promise<unknown>) => work.then(refresh, (failure) => reportIssueError(failure))
        const create = (body: object) => api<ReferenceData>("POST", path, body, getToken)

        return {
            addFiles: async (files: readonly File[]) => {
                setUploadCount((count) => count + files.length)
                await Promise.all(
                    files.map((file) =>
                        attempt(upload(file).then(({ file_id }) => create({ file_id }))).finally(() =>
                            setUploadCount((count) => count - 1),
                        ),
                    ),
                )
            },
            addLink: (link: { url: string; name: string }) => attempt(create(link)),
            setSummary: (reference_id: string, summary: string) =>
                attempt(api("PATCH", `${path}/${reference_id}`, { summary }, getToken)),
            remove: (reference: ReferenceData) =>
                api("DELETE", `${path}/${reference.reference_id}`, undefined, getToken).then(
                    () => {
                        refresh()
                        toast.add({
                            title: `Removed ${reference.name}`,
                            actionProps: {
                                children: "Undo",
                                onClick: () =>
                                    attempt(
                                        create(
                                            reference.file_id
                                                ? { file_id: reference.file_id }
                                                : { url: reference.url, name: reference.name },
                                        ).then((restored) =>
                                            reference.summary
                                                ? api(
                                                      "PATCH",
                                                      `${path}/${restored.reference_id}`,
                                                      { summary: reference.summary },
                                                      getToken,
                                                  ).catch((failure) => reportIssueError(failure))
                                                : undefined,
                                        ),
                                    ),
                            },
                        })
                    },
                    (failure) => reportIssueError(failure),
                ),
        }
    }, [queryClient, workspace, issueId, path, getToken, upload])

    return {
        items,
        isUploading: uploadCount > 0,
        isLoading,
        hasError: isError,
        retry: () => void refetch(),
        ...actions,
    }
}

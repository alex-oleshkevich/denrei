import type { ResolvedFile, UploadFile } from "@denrei/editor"
import { useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { api, type TokenGetter } from "@/lib/api"
import { workspaceQueryKey } from "@/lib/live/sync"
import { queryClient } from "@/lib/query-client"

const DEFAULT_MIME = "application/octet-stream"
const LINK_STALE_MS = 30 * 60 * 1000

type UploadTicket = { path: string; upload: { url: string; method: string; headers: Record<string, string> } }
type StoredFile = { file_id: string; name: string; mime: string; size: number }
type FileLink = StoredFile & { url: string }

export function createFileTransfer(workspace: string, getToken: TokenGetter) {
    const base = `/api/workspaces/${encodeURIComponent(workspace)}`

    const upload: UploadFile = async (file) => {
        const mime = file.type || DEFAULT_MIME
        const ticket = await api<UploadTicket>("POST", `${base}/uploads`, { mime, size: file.size }, getToken)
        const put = await fetch(ticket.upload.url, {
            method: ticket.upload.method,
            headers: ticket.upload.headers,
            body: file,
        })
        if (!put.ok) throw new Error(`Upload failed (${put.status})`)
        const { file_id } = await api<StoredFile>(
            "POST",
            `${base}/files`,
            { path: ticket.path, name: file.name, mime },
            getToken,
        )
        return { file_id }
    }

    const resolveFile = async (file_id: string): Promise<ResolvedFile | undefined> => {
        return queryClient.fetchQuery({
            queryKey: workspaceQueryKey(workspace, "file", file_id),
            queryFn: () => api<FileLink>("GET", `${base}/files/${file_id}`, undefined, getToken),
            staleTime: LINK_STALE_MS,
        })
    }

    return { upload, resolveFile }
}

export function useFileTransfer(workspace: string) {
    const { getToken } = useAuthAdapter()
    return useMemo(() => createFileTransfer(workspace, getToken), [workspace, getToken])
}

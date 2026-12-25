import { toast } from "@denrei/kit/components/ui/toast"
import { useMemo, useRef, useState } from "react"
import { useReferences } from "@/features/issues"
import { apiErrorMessage } from "@/lib/api"
import { planPath } from "../plans-data"

export type Upload = {
    upload_id: string
    file: File
    /** Why it failed. Without one the file is still on its way. */
    error?: string
}

/** The references of a plan, loaded when the panel opens for the first time. */
export function usePlanReferences(workspace: string, planId: string, isOpen: boolean) {
    const [hasOpened, setOpened] = useState(isOpen)
    if (isOpen && !hasOpened) setOpened(true)
    const path = `${planPath(workspace, planId)}/references`
    const { addFile, ...references } = useReferences(workspace, path, hasOpened ? planId : undefined)
    const [uploads, setUploads] = useState<readonly Upload[]>([])
    const isShown = useRef(isOpen)
    isShown.current = isOpen

    const actions = useMemo(() => {
        const dismissUpload = (upload_id: string) =>
            setUploads((current) => current.filter((upload) => upload.upload_id !== upload_id))

        const send = async ({ upload_id, file }: Upload) => {
            setUploads((current) => [
                ...current.filter((upload) => upload.upload_id !== upload_id),
                { upload_id, file },
            ])
            try {
                await addFile(file)
                dismissUpload(upload_id)
            } catch (failure) {
                const error = apiErrorMessage(failure)
                setUploads((current) =>
                    current.map((upload) => (upload.upload_id === upload_id ? { ...upload, error } : upload)),
                )
                if (!isShown.current)
                    toast.add({ title: `Could not upload ${file.name}`, description: error, type: "error" })
            }
        }

        return {
            addFiles: (files: readonly File[]) => {
                for (const file of files) void send({ upload_id: crypto.randomUUID(), file })
            },
            retryUpload: (upload: Upload) => void send(upload),
            dismissUpload,
        }
    }, [addFile])

    return { ...references, uploads, ...actions }
}

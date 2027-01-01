import { CommentEditor, type ReferenceSource, type RenderReference, type UploadFile } from "@denrei/editor"
import { AttachmentChip } from "@denrei/kit/components/app/attachments"
import { Button } from "@denrei/kit/components/ui/button"
import { toast } from "@denrei/kit/components/ui/toast"
import { ArrowUp, Paperclip } from "lucide-react"
import { type ClipboardEvent, type DragEvent, useLayoutEffect, useRef, useState } from "react"
import { useUnsavedGuard } from "@/lib/use-unsaved-guard"

export type CommentBoxProps = {
    onSubmit: (body: string, fileIds: string[]) => Promise<unknown>
    upload?: UploadFile
    references?: readonly ReferenceSource[]
    renderReference?: RenderReference
    autoFocus?: boolean
    onCancel?: () => void
}

const PENDING = "data-focus-pending"

type PickedFile = { key: string; name: string; fileId?: string }

export function CommentBox({ onSubmit, upload, references, renderReference, autoFocus, onCancel }: CommentBoxProps) {
    const box = useRef<HTMLFieldSetElement>(null)
    const [text, setText] = useState("")
    const [isSending, setSending] = useState(false)
    const isSendingRef = useRef(false)
    const [picked, setPicked] = useState<PickedFile[]>([])
    const input = useRef<HTMLInputElement>(null)
    const isUploading = picked.some((file) => !file.fileId)
    useLayoutEffect(() => {
        const field = box.current
        if (!autoFocus || !field) return
        field.setAttribute(PENDING, "")
        return () => field.removeAttribute(PENDING)
    }, [autoFocus])
    const canSend = text.trim().length > 0 && !isSending && !isUploading
    const isEmpty = !text.trim() && picked.length === 0 && !isSending
    useUnsavedGuard(!isEmpty)

    const addFiles = (files: File[]) => {
        if (!upload) return
        for (const file of files) {
            const key = crypto.randomUUID()
            setPicked((list) => [...list, { key, name: file.name }])
            upload(file).then(
                ({ file_id }) =>
                    setPicked((list) => list.map((item) => (item.key === key ? { ...item, fileId: file_id } : item))),
                (failure) => {
                    setPicked((list) => list.filter((item) => item.key !== key))
                    toast.add({
                        title: failure instanceof Error ? failure.message : `Could not upload ${file.name}`,
                        type: "error",
                    })
                },
            )
        }
    }

    const onPaste = (event: ClipboardEvent) => {
        if (!upload || event.clipboardData.files.length === 0) return
        event.preventDefault()
        addFiles([...event.clipboardData.files])
    }
    const onDrop = (event: DragEvent) => {
        if (!upload) return
        event.preventDefault()
        addFiles([...event.dataTransfer.files])
    }

    const send = (body: string) => {
        if (!body.trim() || isSendingRef.current || isUploading) return
        isSendingRef.current = true
        setSending(true)
        onSubmit(
            body.trim(),
            picked.flatMap((file) => file.fileId ?? []),
        )
            .then(() => {
                setText("")
                setPicked([])
            })
            .catch((failure) =>
                toast.add({
                    title: failure instanceof Error ? failure.message : "Could not post the comment",
                    type: "error",
                }),
            )
            .finally(() => {
                isSendingRef.current = false
                setSending(false)
            })
    }

    return (
        <fieldset
            ref={box}
            className="my-3 flex min-w-0 flex-col gap-2 rounded-card border border-line-secondary bg-card p-card shadow-card focus-within:ring-2 focus-within:ring-focus"
            onFocus={() => box.current?.removeAttribute(PENDING)}
            onPasteCapture={onPaste}
            onDragOver={(event) => upload && event.preventDefault()}
            onDrop={onDrop}
            onKeyDown={(event) => {
                if (event.key === "Escape" && !event.nativeEvent.isComposing && isEmpty) onCancel?.()
            }}
        >
            <legend className="sr-only">Comment</legend>
            {picked.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                    {picked.map((file) => (
                        <AttachmentChip
                            key={file.key}
                            name={file.name}
                            isUploading={!file.fileId}
                            onRemove={() => setPicked((list) => list.filter((item) => item.key !== file.key))}
                        />
                    ))}
                </div>
            )}
            {/* biome-ignore lint/a11y/noStaticElementInteractions: keeps the editor focused while a button is tapped, so the row does not move under the finger */}
            <div
                className="group/row flex items-end gap-2 max-md:flex-wrap"
                data-filled={text.trim().length > 0 || undefined}
                onMouseDown={(event) => (event.target as Element).closest("button") && event.preventDefault()}
            >
                <div className="min-w-0 flex-1 text-fg-primary max-md:max-h-[40dvh] max-md:overflow-y-auto max-md:group-focus-within/row:basis-full max-md:group-data-filled/row:basis-full">
                    <CommentEditor
                        value={text}
                        onChange={setText}
                        onSubmit={send}
                        references={references}
                        renderReference={renderReference}
                        autoFocus={autoFocus}
                        editable={!isSending}
                        placeholder="Leave a comment…"
                        aria-label="Comment"
                    />
                </div>
                {onCancel && isEmpty && (
                    <Button variant="ghost" size="sm" onClick={onCancel}>
                        Cancel
                    </Button>
                )}
                {upload && (
                    <>
                        <input
                            ref={input}
                            type="file"
                            multiple
                            hidden
                            onChange={(event) => {
                                addFiles([...(event.target.files ?? [])])
                                event.target.value = ""
                            }}
                        />
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Attach files"
                            title="Attach files"
                            onClick={() => input.current?.click()}
                        >
                            <Paperclip />
                        </Button>
                    </>
                )}
                <Button
                    size="icon-sm"
                    className="max-md:ml-auto"
                    aria-label="Send"
                    title="Send"
                    disabled={!canSend}
                    onClick={() => send(text)}
                >
                    <ArrowUp />
                </Button>
            </div>
        </fieldset>
    )
}

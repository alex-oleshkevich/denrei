import { CommentEditor, type ReferenceSource, type RenderReference } from "@denrei/editor"
import { Button } from "@denrei/kit/components/ui/button"
import { toast } from "@denrei/kit/components/ui/toast"
import { ArrowUp } from "lucide-react"
import { useState } from "react"

export type CommentBoxProps = {
    onSubmit: (body: string) => Promise<unknown>
    references?: readonly ReferenceSource[]
    renderReference?: RenderReference
}

export function CommentBox({ onSubmit, references, renderReference }: CommentBoxProps) {
    const [text, setText] = useState("")
    const [isSending, setSending] = useState(false)
    const canSend = text.trim().length > 0 && !isSending

    const send = (body: string) => {
        if (!body.trim() || isSending) return
        setSending(true)
        onSubmit(body.trim())
            .then(() => setText(""))
            .catch((failure) =>
                toast.add({
                    title: failure instanceof Error ? failure.message : "Could not post the comment",
                    type: "error",
                }),
            )
            .finally(() => setSending(false))
    }

    return (
        <div className="my-3 flex items-end gap-2 rounded-card border border-line-secondary bg-card p-card shadow-card focus-within:ring-2 focus-within:ring-focus">
            <div className="min-w-0 flex-1 text-fg-primary">
                <CommentEditor
                    value={text}
                    onChange={setText}
                    onSubmit={send}
                    references={references}
                    renderReference={renderReference}
                    placeholder="Leave a comment…"
                    aria-label="Comment"
                />
            </div>
            <Button size="icon-sm" aria-label="Send" title="Send" disabled={!canSend} onClick={() => send(text)}>
                <ArrowUp />
            </Button>
        </div>
    )
}

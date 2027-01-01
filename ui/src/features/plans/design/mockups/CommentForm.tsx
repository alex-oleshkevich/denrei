import { Button } from "@denrei/kit/components/ui/button"
import { Textarea } from "@denrei/kit/components/ui/textarea"
import { type KeyboardEvent, useState } from "react"

const MAX_COMMENT_LENGTH = 10_000

/** The text of each comment that could not be saved, for the next time its form opens. */
const unsavedTexts = new Map<string, string>()

export type CommentFormProps = {
    comment_id: string
    initialBody?: string
    saveLabel: string
    /** Resolves to nothing when it did not go through. */
    onSave: (body: string) => Promise<unknown>
    onClose: () => void
}

export function CommentForm({ comment_id, initialBody = "", saveLabel, onSave, onClose }: CommentFormProps) {
    const [body, setBody] = useState(() => unsavedTexts.get(comment_id) ?? initialBody)
    const [isSaving, setSaving] = useState(false)
    const text = body.trim()

    const save = async () => {
        if (!text || isSaving) return
        setSaving(true)
        unsavedTexts.set(comment_id, body)
        if (!(await onSave(text))) return setSaving(false)
        unsavedTexts.delete(comment_id)
        onClose()
    }
    const cancel = () => {
        if (!isSaving) unsavedTexts.delete(comment_id)
        onClose()
    }
    const handleKeyDown = (event: KeyboardEvent) => {
        if (event.nativeEvent.isComposing) return
        if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault()
            void save()
        } else if (event.key === "Escape") {
            event.stopPropagation()
            cancel()
        }
    }

    return (
        <div className="flex flex-col gap-2">
            <Textarea
                autoFocus
                aria-label="Comment"
                placeholder="What should change here?"
                value={body}
                readOnly={isSaving}
                maxLength={MAX_COMMENT_LENGTH}
                onFocus={({ currentTarget }) => currentTarget.setSelectionRange(body.length, body.length)}
                onChange={(event) => setBody(event.target.value)}
                onKeyDown={handleKeyDown}
                className="max-h-48"
            />
            <div className="flex justify-end gap-controls-1.5">
                <Button variant="ghost" size="sm" onClick={cancel}>
                    Cancel
                </Button>
                <Button size="sm" disabled={!text} onClick={() => void save()}>
                    {saveLabel}
                </Button>
            </div>
        </div>
    )
}

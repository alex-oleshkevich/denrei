import { Input } from "@denrei/kit/components/ui/input"
import { useState } from "react"
import { parseEmbed } from "./embed"

export type EmbedInputProps = {
    onSubmit: (url: string) => void
    onCancel: () => void
}

export function EmbedInput({ onSubmit, onCancel }: EmbedInputProps) {
    const [error, setError] = useState(false)

    return (
        <form
            contentEditable={false}
            className="flex flex-col gap-1"
            onSubmit={(event) => {
                event.preventDefault()
                const url = String(new FormData(event.currentTarget).get("url") ?? "").trim()
                if (parseEmbed(url)) onSubmit(url)
                else setError(true)
            }}
        >
            <Input
                name="url"
                autoFocus
                aria-label="Embed URL"
                aria-invalid={error}
                placeholder="Paste a YouTube, Vimeo, Loom or Figma link"
                onChange={() => setError(false)}
                onKeyDown={(event) => event.key === "Escape" && onCancel()}
            />
            {error && <span className="text-ui text-error">Not a supported link</span>}
        </form>
    )
}

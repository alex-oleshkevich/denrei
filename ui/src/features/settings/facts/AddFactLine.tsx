import { inputClass } from "@denrei/kit/components/app/settings/controls"
import { Button } from "@denrei/kit/components/ui/button"
import { cn } from "@denrei/kit/lib/utils"
import { useState } from "react"
import { FACT_KIND_NAME } from "./fact-kinds"
import { FACT_KINDS, type FactInput, type FactKind } from "./facts-data"

const KIND_OPTIONS = FACT_KINDS.map((kind) => ({ value: kind, label: FACT_KIND_NAME[kind] }))

export type AddFactLineProps = {
    kind: FactKind
    onAdd: (input: FactInput) => Promise<boolean>
    onClose: () => void
}

export function AddFactLine({ kind: initialKind, onAdd, onClose }: AddFactLineProps) {
    const [kind, setKind] = useState(initialKind)
    const [text, setText] = useState("")
    const [isSaving, setSaving] = useState(false)

    const add = async () => {
        if (!text.trim() || isSaving) return
        setSaving(true)
        try {
            if (await onAdd({ kind, text: text.trim() })) setText("")
        } finally {
            setSaving(false)
        }
    }

    return (
        <div className="flex flex-wrap items-center gap-2">
            <input
                // biome-ignore lint/a11y/noAutofocus: the person just pressed Add fact
                autoFocus
                aria-label="New fact"
                placeholder="One sentence, e.g. Card payments retry 3 times"
                maxLength={2000}
                value={text}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={(event) => {
                    if (event.key === "Enter") void add()
                    if (event.key === "Escape") onClose()
                }}
                className={`${inputClass} flex-1 basis-60`}
            />
            <select
                aria-label="Kind"
                value={kind}
                onChange={(event) => setKind(event.target.value as FactKind)}
                className={cn(inputClass, "w-fit")}
            >
                {KIND_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                        {option.label}
                    </option>
                ))}
            </select>
            <Button disabled={!text.trim() || isSaving} onClick={() => void add()}>
                Add
            </Button>
            <Button variant="ghost" onClick={onClose}>
                Done
            </Button>
        </div>
    )
}

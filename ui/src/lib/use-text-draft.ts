import { useSavedText } from "@denrei/kit/lib/use-saved-text"
import { useEffect, useEffectEvent, useLayoutEffect, useState } from "react"
import { useUnsavedGuard } from "./use-unsaved-guard"

type Draft = { value: string; base: string; status: "pending" | "failed" | "saved" }

export function useTextDraft(saved: string, send: (text: string) => unknown) {
    const [draft, setDraft] = useState<Draft>()
    useUnsavedGuard(!!draft && draft.status !== "saved")

    // The save can resolve before the collection publishes the new value.
    if (draft?.status === "saved" && saved !== draft.base) setDraft(undefined)

    const commit = async (value: string) => {
        if (draft?.status === "pending" && draft.value === value) return
        if (draft?.status !== "pending" && value === saved) {
            setDraft(undefined)
            return
        }

        const attempt: Draft = { value, base: saved, status: "pending" }
        setDraft(attempt)
        let success = false
        try {
            success = (await send(value)) !== false
        } catch {
            // The page reports the error. Keep this draft available for retry.
        }
        setDraft((current) => (current === attempt ? { ...attempt, status: success ? "saved" : "failed" } : current))
    }

    const retry = useEffectEvent(() => {
        if (draft?.status === "failed") commit(draft.value)
    })
    useEffect(() => {
        if (draft?.status !== "failed") return
        window.addEventListener("online", retry)
        return () => window.removeEventListener("online", retry)
    }, [draft?.status])

    return { value: draft?.value ?? saved, commit }
}

export function useTitleDraft(saved: string, send: (title: string) => unknown, allowEmpty = false) {
    const { value, commit } = useTextDraft(saved, send)
    const ref = useSavedText(value)
    const save = (field: HTMLTextAreaElement) => {
        const next = field.value.trim()
        field.value = next || (allowEmpty ? "" : value)
        if (field.value !== value) commit(field.value)
    }
    const flush = useEffectEvent(save)
    useLayoutEffect(() => {
        const field = ref.current
        return () => {
            if (field && field === document.activeElement) flush(field)
        }
    }, [ref])
    return { ref, value, save }
}

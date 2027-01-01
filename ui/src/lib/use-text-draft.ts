import { useSavedText } from "@denrei/kit/lib/use-saved-text"
import { type KeyboardEvent, useEffect, useEffectEvent, useLayoutEffect, useState } from "react"
import { useUnsavedGuard } from "./use-unsaved-guard"

type Draft = { value: string; base: string; status: "pending" | "failed" | "saved" }

export function useTextDraft(saved: string, send: (text: string) => unknown) {
    const [draft, setDraft] = useState<Draft>()
    const failed = draft?.status === "failed" ? draft : undefined
    useUnsavedGuard(!!draft && draft.status !== "saved")

    // The save can resolve before the collection publishes the new value.
    if ((draft?.status === "saved" && saved !== draft.base) || failed?.value === saved) setDraft(undefined)

    const save = async (value: string) => {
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

    const commit = (value: string) => {
        if (failed && failed.base !== saved && value !== saved) {
            setDraft({ ...failed, value })
            return
        }
        return save(value)
    }

    const retry = useEffectEvent(() => {
        if (failed && failed.base === saved) save(failed.value)
    })
    useEffect(() => {
        if (draft?.status !== "failed") return
        window.addEventListener("online", retry)
        return () => window.removeEventListener("online", retry)
    }, [draft?.status])

    const recovery = failed && {
        conflict: failed.base !== saved,
        saved,
        retry: () => save(failed.value),
        discard: () => setDraft(undefined),
    }
    return { value: draft?.value ?? saved, commit, recovery }
}

export function useTitleDraft(saved: string, send: (title: string) => unknown, allowEmpty = false) {
    const { value, commit, recovery } = useTextDraft(saved, send)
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
    const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
        if (event.nativeEvent.isComposing) return
        const field = event.currentTarget
        if (event.key === "Escape") field.value = value
        else if (event.key !== "Enter") return
        else if (recovery && !recovery.conflict && field.value.trim() === value) recovery.retry()
        event.preventDefault()
        field.blur()
        if (event.key === "Enter")
            field.closest("article")?.querySelector<HTMLElement>('[aria-label="Description"]')?.focus()
    }
    return { ref, value, save, onKeyDown, recovery }
}

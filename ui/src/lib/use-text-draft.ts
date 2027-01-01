import { toast } from "@denrei/kit/components/ui/toast"
import { useSavedText } from "@denrei/kit/lib/use-saved-text"
import { type KeyboardEvent, useEffectEvent, useLayoutEffect, useRef, useState } from "react"
import { useUnsavedGuard } from "./use-unsaved-guard"

type Draft = { value: string; base: string; status: "pending" | "failed" | "checking" | "saved" }
type RefreshText = () => Promise<string | undefined>

export function useTextDraft(saved: string, send: (text: string) => unknown, refresh: RefreshText) {
    const [draft, setDraft] = useState<Draft>()
    const failed = draft?.status === "failed" || draft?.status === "checking" ? draft : undefined
    const active = useRef<Draft>(undefined)
    const latestSaved = useRef(saved)
    useUnsavedGuard(!!draft && draft.status !== "saved")

    // Blur can commit a newer value before the recovery button's click.
    const update = (next?: Draft) => {
        active.current = next
        setDraft(next)
    }
    useLayoutEffect(() => {
        latestSaved.current = saved
    }, [saved])
    useLayoutEffect(
        () => () => {
            active.current = undefined
        },
        [],
    )

    // The save can resolve before the collection publishes the new value.
    if (draft?.status === "saved" && saved !== draft.base) setDraft(undefined)

    const save = async (value: string) => {
        if (draft?.status === "pending" && draft.value === value) return
        if (draft?.status !== "pending" && value === saved) {
            update()
            return
        }

        const attempt: Draft = { value, base: saved, status: "pending" }
        update(attempt)
        let success = false
        try {
            success = (await send(value)) !== false
        } catch {
            // The page reports the error. Keep this draft available for retry.
        }
        if (active.current === attempt) update({ ...attempt, status: success ? "saved" : "failed" })
    }

    const commit = (value: string) => {
        if (failed) {
            if (active.current === failed && value !== failed.value) update({ ...failed, value, status: "failed" })
            return
        }
        return save(value)
    }

    const retry = async () => {
        const local = active.current
        if (local?.status !== "failed") return
        const checking: Draft = { ...local, status: "checking" }
        update(checking)
        const fresh = await refresh().catch(() => undefined)
        if (active.current !== checking) return
        if (fresh === local.value) return update()
        // Only replace the version the person saw when choosing Retry or Replace.
        if (fresh === saved && latestSaved.current === saved) return save(local.value)
        update(local)
        if (fresh === undefined) toast.add({ title: "Could not check the saved text. Try again.", type: "error" })
    }

    const recovery = failed && {
        conflict: failed.base !== saved,
        saved,
        checking: failed.status === "checking",
        retry,
        discard: () => update(),
    }
    return { value: draft?.value ?? saved, commit, recovery }
}

export function useTitleDraft(
    saved: string,
    send: (title: string) => unknown,
    refresh: RefreshText,
    allowEmpty = false,
) {
    const { value, commit, recovery } = useTextDraft(saved, send, refresh)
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
        event.preventDefault()
        field.blur()
        if (event.key === "Enter") {
            if (recovery && !recovery.conflict) void recovery.retry()
            field.closest("article")?.querySelector<HTMLElement>('[aria-label="Description"]')?.focus()
        }
    }
    return { ref, value, save, onKeyDown, recovery }
}

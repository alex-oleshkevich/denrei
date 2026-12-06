import { toast } from "../components/ui/toast"

/** `execCommand` path for insecure contexts (plain http on a LAN host) where `navigator.clipboard` is undefined. */
function legacyCopy(text: string): boolean {
    const area = document.createElement("textarea")
    area.value = text
    area.setAttribute("readonly", "")
    area.setAttribute("aria-hidden", "true")
    area.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none"
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null
    document.body.append(area)
    try {
        area.select()
        return document.execCommand("copy")
    } catch {
        return false
    } finally {
        area.remove()
        active?.focus({ preventScroll: true })
    }
}

/**
 * Copies `text` and confirms with a toast: "Copied <what>" or "Couldn't copy <what>".
 * Resolves `true` on success so callers can show inline feedback too.
 */
export async function copyToClipboard(text: string, what: string): Promise<boolean> {
    let ok: boolean
    if (navigator.clipboard?.writeText) {
        ok = await navigator.clipboard.writeText(text).then(
            () => true,
            () => false,
        )
    } else {
        ok = legacyCopy(text)
    }
    if (ok) toast.add({ title: `Copied ${what}`, type: "success", timeout: 2500 })
    else toast.add({ title: `Couldn’t copy ${what}`, type: "error" })
    return ok
}

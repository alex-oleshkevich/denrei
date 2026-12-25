import { toast } from "@denrei/kit/components/ui/toast"

const CHECK_INTERVAL_MS = 30 * 60_000

export function offerUpdates(entryScript: string) {
    const timer = setInterval(async () => {
        const page = await fetch("/", { cache: "no-store" }).catch(() => null)
        if (!page?.ok || (await page.text()).includes(entryScript)) return

        clearInterval(timer)
        toast.add({
            title: "A new version of Denrei is ready",
            actionProps: { children: "Reload", onClick: () => location.reload() },
            timeout: 0,
        })
    }, CHECK_INTERVAL_MS)
}

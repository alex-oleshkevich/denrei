const SAFE_PROTOCOLS = ["http:", "https:"]

export function safeUrl(url: string | undefined): string | undefined {
    if (!url) return undefined
    try {
        return SAFE_PROTOCOLS.includes(new URL(url, location.origin).protocol) ? url : undefined
    } catch {
        return undefined
    }
}

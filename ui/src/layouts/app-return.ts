let lastAppHref: string | undefined

/** Settings paths are skipped: on the way in, the app shell sees the new location once before it unmounts. */
export function rememberAppHref(pathname: string, href: string): void {
    if (!/^\/[^/]+\/settings(?:\/|$)/.test(pathname)) lastAppHref = href
}

export function appReturnHref(workspace: string): string {
    const home = `/${workspace}`
    const inWorkspace = lastAppHref === home || /^[/?]/.test(lastAppHref?.slice(home.length) ?? "")
    return lastAppHref?.startsWith(home) && inWorkspace ? lastAppHref : home
}

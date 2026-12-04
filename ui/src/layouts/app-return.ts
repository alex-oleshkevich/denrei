// Where "Back to app" and Esc leave settings to: the last location the app shell showed.
let lastAppHref: string | undefined

/**
 * Records an app location. Settings paths are skipped: on the way into settings the app shell still sees the new
 * location once before it unmounts.
 */
export function rememberAppHref(pathname: string, href: string): void {
    if (!/^\/[^/]+\/settings(?:\/|$)/.test(pathname)) lastAppHref = href
}

/** The remembered app location inside `workspace`, else the workspace home. */
export function appReturnHref(workspace: string): string {
    const home = `/${workspace}`
    const inWorkspace = lastAppHref === home || /^[/?]/.test(lastAppHref?.slice(home.length) ?? "")
    return lastAppHref?.startsWith(home) && inWorkspace ? lastAppHref : home
}

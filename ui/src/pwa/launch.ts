type LaunchQueue = { setConsumer(consumer: (launch: { targetURL?: string }) => void): void }

declare global {
    interface Window {
        launchQueue?: LaunchQueue
    }
}

/** A launch only brings the open window to the front, so the page of an app shortcut is opened here. */
export function followLaunches(open: (href: string) => void) {
    window.launchQueue?.setConsumer(({ targetURL }) => {
        if (!targetURL || targetURL === location.href) return
        const { pathname, search, hash } = new URL(targetURL)

        // The app icon asks for the workspace home; a window that is already in the workspace stays as the person left it.
        const isAppIcon = pathname.split("/").length === 3 && pathname.endsWith("/")
        if (!isAppIcon || !location.pathname.startsWith(pathname)) open(pathname + search + hash)
    })
}

import { useSyncExternalStore } from "react"

type InstallPromptEvent = Event & { prompt(): Promise<unknown> }

let installApp: (() => void) | undefined
const listeners = new Set<() => void>()

function setInstallApp(next: (() => void) | undefined) {
    installApp = next
    for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
    listeners.add(listener)
    return () => listeners.delete(listener)
}

export const forgetInstallPrompt = () => setInstallApp(undefined)

window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault()
    setInstallApp(() => {
        // The browser accepts one prompt per event and sends a new event if the app can still be installed.
        forgetInstallPrompt()
        void (event as InstallPromptEvent).prompt()
    })
})
window.addEventListener("appinstalled", forgetInstallPrompt)

/** Opens the install dialog of the browser; undefined when the open workspace is installed or the browser cannot install it. */
export function useInstallApp() {
    return useSyncExternalStore(subscribe, () => installApp)
}

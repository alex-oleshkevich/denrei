import { toast } from "@denrei/kit/components/ui/toast"

/** A network that is back does not answer at once. */
const RECONNECT_MS = 1000

let connection: Promise<void> | undefined

async function reconnect() {
    toast.add({ title: "You are offline. Your changes are saved when the connection is back." })
    while (!navigator.onLine) {
        await new Promise((resolve) => window.addEventListener("online", resolve, { once: true }))
        await new Promise((resolve) => setTimeout(resolve, RECONNECT_MS))
    }
    connection = undefined
}

/** Waits before a request is sent, never after: one that broke off may have reached the server. */
export async function whenOnline() {
    if (!navigator.onLine) connection ??= reconnect()
    await connection
}

async function askBeforeClosingUntil(save: Promise<unknown>) {
    const ask = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", ask)
    await save.catch(() => undefined)
    window.removeEventListener("beforeunload", ask)
}

export type SaveQueueOptions = {
    /** A save that starts without a connection waits for it. */
    waitsForConnection?: boolean
}

export function createSaveQueue<T>({ waitsForConnection = false }: SaveQueueOptions = {}) {
    const saves = new Map<string | number, Promise<T | undefined>>()
    return {
        // A save sends whole values, so the saves of one key run in order and the last one wins.
        saveInOrder: <Saved extends T>(key: string | number, send: () => Promise<Saved>) => {
            const save = (saves.get(key) ?? Promise.resolve())
                .catch(() => undefined)
                .then(() => (waitsForConnection ? whenOnline().then(send) : send()))
            saves.set(key, save)
            if (waitsForConnection && !navigator.onLine) void askBeforeClosingUntil(save)
            save.catch(() => saves.get(key) === save && saves.delete(key))
            return save
        },
        // Unlike a save, it is not sent when the save before it failed. Its own failure never blocks the next one.
        sendAfterSaves: <Sent extends T>(key: string | number, send: () => Promise<Sent>) => {
            const sent = (saves.get(key) ?? Promise.resolve()).then(send)
            saves.set(
                key,
                sent.catch(() => undefined),
            )
            return sent
        },
        settled: (key: string | number) => (saves.get(key) ?? Promise.resolve()).catch(() => undefined),
        allSettled: () => Promise.allSettled(saves.values()),
        isLatestSave: (key: string | number, save: Promise<T>) => saves.get(key) === save,
    }
}

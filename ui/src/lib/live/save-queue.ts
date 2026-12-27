export function createSaveQueue<T>() {
    const saves = new Map<string | number, Promise<T | undefined>>()
    return {
        // A save sends whole values, so the saves of one key run in order and the last one wins.
        saveInOrder: <Saved extends T>(key: string | number, send: () => Promise<Saved>) => {
            const save = (saves.get(key) ?? Promise.resolve()).catch(() => undefined).then(send)
            saves.set(key, save)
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

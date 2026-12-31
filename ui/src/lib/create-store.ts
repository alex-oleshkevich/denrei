export type Store<State> = ReturnType<typeof createStore<State>>

/** State that changes many times a second while a person draws or drags, so only what shows it renders again. */
export function createStore<State>(state: State) {
    const listeners = new Set<() => void>()
    return {
        get: () => state,
        set: (change: Partial<State>) => {
            state = { ...state, ...change }
            for (const listener of listeners) listener()
        },
        subscribe: (listener: () => void) => {
            listeners.add(listener)
            return () => {
                listeners.delete(listener)
            }
        },
    }
}

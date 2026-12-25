import { useCallback, useSyncExternalStore } from "react"

export const MOBILE_QUERY = "(max-width: 767px)"
export const PHONE_KEYBOARD_QUERY = `${MOBILE_QUERY} and (pointer: coarse)`

const queryLists = new Map<string, MediaQueryList>()

function queryList(query: string): MediaQueryList {
    let list = queryLists.get(query)
    if (!list) {
        list = window.matchMedia(query)
        queryLists.set(query, list)
    }
    return list
}

export function useMediaQuery(query: string): boolean {
    const subscribe = useCallback(
        (onChange: () => void) => {
            queryList(query).addEventListener("change", onChange)
            return () => queryList(query).removeEventListener("change", onChange)
        },
        [query],
    )
    return useSyncExternalStore(
        subscribe,
        () => queryList(query).matches,
        () => false,
    )
}

export const useIsMobile = () => useMediaQuery(MOBILE_QUERY)

/** True where focus on a field raises an on-screen keyboard. A narrow desktop window has none. */
export const useHasPhoneKeyboard = () => useMediaQuery(PHONE_KEYBOARD_QUERY)

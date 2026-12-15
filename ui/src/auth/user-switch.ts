export function userSwitched(previous: string | null, current: string | null | undefined) {
    return previous !== null && previous !== (current ?? null)
}

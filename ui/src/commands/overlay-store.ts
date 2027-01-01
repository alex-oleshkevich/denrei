import type { Hue } from "@denrei/kit/components/app/initial-mark"
import { useEffect, useSyncExternalStore } from "react"

export type OverlayName =
    | "command"
    | "shortcuts"
    | "createIssue"
    | "createEpic"
    | "createLoop"
    | "createMockup"
    | "createRelease"
    | "createEnvironment"
    | "createApp"
    | "createLabel"
    | "createPlanningStatus"
    | "createStabilizingStatus"
    | "inviteMembers"
    | "createAgent"
    | "addMcpServer"
export type CreateIssueParent = { issue_id: string; key: string; project_id: string }
export type CreateIssueEpic = { epic_id: string; project_id: string; title: string; hue: Hue }
export type CreateIssueRelease = { release_id: string; project_id: string }
export type CreateIssueDefaults = {
    projectId?: string
    statusId?: string
    parent?: CreateIssueParent
    epic?: CreateIssueEpic
    release?: CreateIssueRelease
}

const PAGE_HOSTED_OVERLAYS: readonly OverlayName[] = [
    "createLabel",
    "createPlanningStatus",
    "createStabilizingStatus",
    "inviteMembers",
    "createAgent",
    "addMcpServer",
]

type ActiveOverlay = { name: OverlayName | null; seq: number; defaults?: CreateIssueDefaults }

let active: ActiveOverlay = { name: null, seq: 0 }
const listeners = new Set<() => void>()

function setActive(name: OverlayName | null, defaults?: CreateIssueDefaults) {
    active = { name, seq: active.seq + 1, defaults }
    for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
    listeners.add(listener)
    return () => listeners.delete(listener)
}

export const openOverlay = (name: OverlayName, defaults?: CreateIssueDefaults) => setActive(name, defaults)
export const closeOverlay = () => setActive(null)
export const isOverlayActive = (name: OverlayName) => active.name === name
export const isOverlayRequestPending = () => active.name !== null && PAGE_HOSTED_OVERLAYS.includes(active.name)
export const toggleOverlay = (name: OverlayName) => (active.name === name ? setActive(null) : setActive(name))

export function useActiveOverlay(): OverlayName | null {
    return useSyncExternalStore(subscribe, () => active.name)
}

export function useOverlayRequest(): ActiveOverlay {
    return useSyncExternalStore(subscribe, () => active)
}

export function useDropOverlayRequest(name: OverlayName, isPageBlocked: boolean) {
    const { name: requested } = useOverlayRequest()
    useEffect(() => {
        if (isPageBlocked && requested === name) closeOverlay()
    }, [isPageBlocked, requested, name])
}

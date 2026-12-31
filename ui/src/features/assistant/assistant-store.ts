import { useSyncExternalStore } from "react"
import { createStore } from "@/lib/create-store"

type AssistantState = {
    isOpen: boolean
    /** The chat of each workspace and project. A chat with a project reaches that project only. */
    chats: Readonly<Record<string, string | undefined>>
}

export const CLOSED_ASSISTANT: AssistantState = { isOpen: false, chats: {} }

// Outlives a screen, so the chat stays open while the person moves between pages.
export const assistantStore = createStore(CLOSED_ASSISTANT)

export const chatKeyOf = (workspace: string, projectId: string | undefined) => `${workspace}/${projectId ?? ""}`

export const useAssistantState = () => useSyncExternalStore(assistantStore.subscribe, assistantStore.get)

export const useIsAssistantOpen = () =>
    useSyncExternalStore(assistantStore.subscribe, () => assistantStore.get().isOpen)

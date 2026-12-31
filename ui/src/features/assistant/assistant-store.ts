import { useSyncExternalStore } from "react"
import { createStore } from "@/lib/create-store"

type AssistantState = {
    isOpen: boolean
    /** The chat of each workspace and project. A chat with a project reaches that project only. */
    chats: Readonly<Record<string, string | undefined>>
    /** What the person typed and did not send, by the same key. */
    drafts: Readonly<Record<string, string | undefined>>
}

export const CLOSED_ASSISTANT: AssistantState = { isOpen: false, chats: {}, drafts: {} }

// Outlives a screen, so the chat stays open while the person moves between pages.
export const assistantStore = createStore(CLOSED_ASSISTANT)

export const chatKeyOf = (workspace: string, projectId: string | undefined) => `${workspace}/${projectId ?? ""}`

export const assistantDraft = (chatKey: string) => ({
    text: assistantStore.get().drafts[chatKey] ?? "",
    onChange: (text: string) => assistantStore.set({ drafts: { ...assistantStore.get().drafts, [chatKey]: text } }),
})

export const useAssistantChat = (chatKey: string) =>
    useSyncExternalStore(assistantStore.subscribe, () => assistantStore.get().chats[chatKey])

export const useIsAssistantOpen = () =>
    useSyncExternalStore(assistantStore.subscribe, () => assistantStore.get().isOpen)

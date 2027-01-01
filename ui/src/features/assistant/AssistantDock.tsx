import type { RemovableChip } from "@denrei/kit/components/app/removable-chips"
import { SelectionToolbar } from "@denrei/kit/components/app/selection-toolbar"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { useRouter } from "@tanstack/react-router"
import { Sparkles, TextSelect } from "lucide-react"
import { type ReactNode, Suspense, useRef, useState } from "react"
import { CommandButton, commands, usePageCommandContext } from "@/commands"
import { HotkeyHint } from "@/commands/HotkeyHint"
import { assistantDraft, assistantStore, chatKeyOf, useAssistantChat, useIsAssistantOpen } from "@/lib/assistant-store"
import { unsent } from "@/lib/carried-text"
import { lazyPart } from "@/lib/lazy-part"

const MAX_SELECTED_TEXT_CHARS = 20_000
const SELECTION_LABEL_CHARS = 40

const AssistantPanel = lazyPart(() => import("./AssistantPanel"), "AssistantPanel")

const quoted = (text: string) =>
    text.length > SELECTION_LABEL_CHARS ? `“${text.slice(0, SELECTION_LABEL_CHARS)}…”` : `“${text}”`

export function AssistantButton() {
    const isOpen = useIsAssistantOpen()
    // On a phone it is an icon beside the other header icons, and the open sheet covers it.
    const isMobile = useIsMobile()
    return (
        <CommandButton
            commandId="ask-assistant"
            variant={isMobile ? "ghost" : "toggle"}
            size={isMobile ? "icon" : "sm"}
            aria-pressed={isOpen}
            className={isMobile ? "text-fg-tertiary" : undefined}
        >
            <Sparkles />
            <span className="max-md:sr-only">Assistant</span>
        </CommandButton>
    )
}

export type AssistantSubject = { label: string; icon: ReactNode; input: { page_id: string } }

export type AssistantDockProps = {
    workspace: string
    projectId?: string
    /** What the person reads: the first chip of the message, and what goes with it. */
    subject: AssistantSubject
    /** A selection inside an element that matches this can be asked about. */
    selectionWithin: string
    /** Whether the person can set the Assistant up. */
    canManageAgents: boolean
}

/** The Assistant beside a screen: its command, the button on a text selection and the chat panel. */
export function AssistantDock({ workspace, projectId, subject, selectionWithin, canManageAgents }: AssistantDockProps) {
    const router = useRouter()
    const chatKey = chatKeyOf(workspace, projectId)
    const isOpen = useIsAssistantOpen()
    const sessionId = useAssistantChat(chatKey)
    const [hasSubject, setHasSubject] = useState(true)
    const [attached, setAttached] = useState<string>()
    const [focusRequest, setFocusRequest] = useState(0)
    const selected = useRef("")
    const askHotkey = commands.find(({ id }) => id === "ask-assistant")?.hotkey

    const setSessionId = (session_id: string | undefined) =>
        assistantStore.set({ chats: { ...assistantStore.get().chats, [chatKey]: session_id } })
    const requestFocus = () => setFocusRequest((count) => count + 1)
    // The box is read when the send ends, so text typed since then stays, also in a box opened since then.
    // `attached` is the value of the render that sent, so a selection added since then stays too.
    const clearSent = (sent?: string) => {
        if (sent !== undefined) {
            const draft = assistantDraft(chatKey)
            draft.onChange(unsent(draft.text, sent))
        }
        setAttached((current) => (current === attached ? undefined : current))
    }
    const close = () => {
        setAttached(undefined)
        assistantStore.set({ isOpen: false })
    }
    // With a new selection the chat takes it; without one, the same call opens and closes.
    const ask = () => {
        const text = Array.from(selected.current).slice(0, MAX_SELECTED_TEXT_CHARS).join("")
        if (isOpen && (!text || text === attached)) return close()
        setHasSubject(true)
        setAttached(text || undefined)
        requestFocus()
        assistantStore.set({ isOpen: true })
    }
    const startNew = () => {
        setSessionId(undefined)
        setHasSubject(true)
        requestFocus()
    }
    const openFull = (session_id: string) => {
        const target = { to: "/$workspace/assistant/$session_id" as const, params: { workspace, session_id } }
        void router.navigate(target).then(() => {
            if (router.state.location.pathname === router.buildLocation(target).pathname) close()
        })
    }
    const hasChat = isOpen && sessionId !== undefined
    usePageCommandContext({
        assistant: {
            ask,
            startNew: hasChat ? startNew : undefined,
            openFull: hasChat ? () => openFull(sessionId) : undefined,
        },
    })

    const chips: RemovableChip[] = []
    if (hasSubject) chips.push({ id: "subject", label: subject.label, icon: subject.icon })
    if (attached) chips.push({ id: "selection", label: quoted(attached), icon: <TextSelect /> })

    return (
        <>
            <SelectionToolbar
                aria-label="Selected text"
                within={selectionWithin}
                onSelectionChange={(text) => {
                    selected.current = text
                }}
            >
                <CommandButton commandId="ask-assistant" variant="ghost" size="sm" className="text-primary">
                    <Sparkles />
                    Ask assistant
                    {askHotkey && (
                        <span aria-hidden className="max-md:hidden">
                            <HotkeyHint hotkey={askHotkey} />
                        </span>
                    )}
                </CommandButton>
            </SelectionToolbar>
            {isOpen && (
                <Suspense fallback={null}>
                    <AssistantPanel
                        // The message box reads its draft once, so another chat key needs another box.
                        key={chatKey}
                        workspace={workspace}
                        projectId={projectId}
                        sessionId={sessionId}
                        chips={chips}
                        onRemoveChip={(id) => {
                            if (id === "subject") setHasSubject(false)
                            setAttached(undefined)
                        }}
                        about={{ plan_id: null, ...(hasSubject ? subject.input : {}), selected_text: attached }}
                        focusRequest={focusRequest}
                        canManageAgents={canManageAgents}
                        draft={assistantDraft(chatKey)}
                        onStarted={(session_id, sent) => {
                            clearSent(sent)
                            setSessionId(session_id)
                        }}
                        onSent={clearSent}
                        onNewChat={startNew}
                        onClose={close}
                    />
                </Suspense>
            )}
        </>
    )
}

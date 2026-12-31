import type { RemovableChip } from "@denrei/kit/components/app/removable-chips"
import { SelectionToolbar } from "@denrei/kit/components/app/selection-toolbar"
import { useNavigate } from "@tanstack/react-router"
import { Sparkles, TextSelect } from "lucide-react"
import { type ReactNode, Suspense, useRef, useState } from "react"
import { CommandButton, commands, usePageCommandContext } from "@/commands"
import { HotkeyHint } from "@/commands/HotkeyHint"
import { lazyPart } from "@/lib/lazy-part"
import { assistantStore, chatKeyOf, useAssistantState, useIsAssistantOpen } from "./assistant-store"

const MAX_SELECTED_TEXT_CHARS = 20_000
const SELECTION_LABEL_CHARS = 40

const AssistantPanel = lazyPart(() => import("./AssistantPanel"), "AssistantPanel")

const quoted = (text: string) =>
    text.length > SELECTION_LABEL_CHARS ? `“${text.slice(0, SELECTION_LABEL_CHARS)}…”` : `“${text}”`

export function AssistantButton() {
    const isOpen = useIsAssistantOpen()
    return (
        <CommandButton
            commandId="ask-assistant"
            variant="outline"
            size="sm"
            aria-pressed={isOpen}
            className="aria-pressed:bg-brand/10 aria-pressed:text-brand max-md:border-transparent"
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
}

/** The Assistant beside a screen: its command, the button on a text selection and the chat panel. */
export function AssistantDock({ workspace, projectId, subject, selectionWithin }: AssistantDockProps) {
    const navigate = useNavigate()
    const { isOpen, chats } = useAssistantState()
    const chatKey = chatKeyOf(workspace, projectId)
    const sessionId = chats[chatKey]
    const [hasSubject, setHasSubject] = useState(true)
    const [attached, setAttached] = useState<string>()
    const [focusRequest, setFocusRequest] = useState(0)
    const selected = useRef("")
    const askHotkey = commands.find(({ id }) => id === "ask-assistant")?.hotkey

    const setSessionId = (session_id: string | undefined) =>
        assistantStore.set({ chats: { ...assistantStore.get().chats, [chatKey]: session_id } })
    const requestFocus = () => setFocusRequest((count) => count + 1)
    const close = () => {
        setAttached(undefined)
        assistantStore.set({ isOpen: false })
    }
    // With a new selection the chat takes it; without one, the same call opens and closes.
    const ask = () => {
        const text = Array.from(selected.current).slice(0, MAX_SELECTED_TEXT_CHARS).join("")
        if (isOpen && (!text || text === attached)) return close()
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
        close()
        void navigate({ to: "/$workspace/assistant/$session_id", params: { workspace, session_id } })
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
                <CommandButton commandId="ask-assistant" variant="ghost" size="sm" className="text-brand">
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
                        workspace={workspace}
                        projectId={projectId}
                        sessionId={sessionId}
                        chips={chips}
                        onRemoveChip={(id) => (id === "subject" ? setHasSubject(false) : setAttached(undefined))}
                        about={{ ...(hasSubject ? subject.input : {}), selected_text: attached }}
                        focusRequest={focusRequest}
                        onStarted={(session_id) => {
                            setSessionId(session_id)
                            setAttached(undefined)
                        }}
                        onSent={() => setAttached(undefined)}
                        onNewChat={startNew}
                        onClose={close}
                    />
                </Suspense>
            )}
        </>
    )
}

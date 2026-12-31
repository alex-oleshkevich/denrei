import { useEffect, useRef } from "react"
import { assistantStore, CLOSED_ASSISTANT, chatKeyOf } from "@/lib/assistant-store"
import { ScreenAt } from "@/test/screen-story"
import { mockAgentChoices, mockSession } from "@/test/session-handlers"
import { sampleAssistantChoice, sampleAssistantSession } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { AssistantButton, AssistantDock, type AssistantDockProps } from "./AssistantDock"

type BesideTextProps = AssistantDockProps & { isTextSelected?: boolean }

function BesideText({ isTextSelected, ...props }: BesideTextProps) {
    const paragraph = useRef<HTMLParagraphElement>(null)
    useEffect(() => {
        if (isTextSelected && paragraph.current) window.getSelection()?.selectAllChildren(paragraph.current)
    }, [isTextSelected])

    return (
        <div className="@container/panel relative flex min-h-0 flex-1">
            <div className="flex min-w-0 flex-1 flex-col items-start gap-4 p-4">
                <AssistantButton />
                <p ref={paragraph} data-sample-text className="max-w-md text-body text-fg-primary">
                    Every server release goes through the same steps, so anyone on the team can run it.
                </p>
            </div>
            <AssistantDock {...props} />
        </div>
    )
}

const openAssistant = (sessionId?: string) => {
    assistantStore.set({ isOpen: true, chats: { [chatKeyOf("acme", undefined)]: sessionId } })
    return () => assistantStore.set(CLOSED_ASSISTANT)
}

const meta = preview.meta({
    title: "Blocks/Assistant/Dock",
    component: BesideText,
    args: {
        workspace: "acme",
        subject: { label: "Release checklist", icon: "📦", input: { page_id: "01900000-0000-7000-8000-000000000001" } },
        selectionWithin: "[data-sample-text]",
        canManageAgents: true,
    },
    parameters: { layout: "fullscreen" },
    render: (args) => (
        <ScreenAt path="/acme/pages/release-checklist">
            <BesideText {...args} />
        </ScreenAt>
    ),
    beforeEach({ msw }) {
        msw.use(...mockSession(sampleAssistantSession), ...mockAgentChoices([sampleAssistantChoice]))
        return () => assistantStore.set(CLOSED_ASSISTANT)
    },
})

export const Closed = meta.story({})

export const SelectedText = meta.story({ args: { isTextSelected: true } })

export const Open = meta.story({ beforeEach: () => openAssistant() })

export const OpenWithChat = meta.story({ beforeEach: () => openAssistant(sampleAssistantSession.session_id) })

export const Dark = meta.story({ ...OpenWithChat.input, globals: { theme: "dark" } })

export const Phone = meta.story({
    ...OpenWithChat.input,
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

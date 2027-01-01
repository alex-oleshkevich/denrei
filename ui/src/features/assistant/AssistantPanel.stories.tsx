import { TextSelect } from "lucide-react"
import { fn } from "storybook/test"
import { usePageCommandContext } from "@/commands"
import { ScreenAt } from "@/test/screen-story"
import { mockAgentChoices, mockSession } from "@/test/session-handlers"
import { sampleAssistantChoice, sampleAssistantSession } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { AssistantPanel, type AssistantPanelProps } from "./AssistantPanel"

// The dock publishes these; without them the header buttons do nothing.
function WithCommands(props: AssistantPanelProps) {
    usePageCommandContext({ assistant: { ask: fn(), startNew: props.onNewChat, openFull: fn() } })
    return <AssistantPanel {...props} />
}

const meta = preview.meta({
    title: "Blocks/Assistant/Panel",
    component: AssistantPanel,
    args: {
        workspace: "acme",
        chips: [
            { id: "subject", label: "Release checklist", icon: "📦" },
            { id: "selection", label: "“Ask the team to merge.”", icon: <TextSelect /> },
        ],
        about: { page_id: "01900000-0000-7000-8000-000000000001" },
        focusRequest: 0,
        canManageAgents: true,
        draft: { text: "", onChange: fn() },
        onRemoveChip: fn(),
        onStarted: fn(),
        onSent: fn(),
        onNewChat: fn(),
        onClose: fn(),
    },
    parameters: { layout: "fullscreen" },
    render: (args) => (
        <ScreenAt path="/acme/pages/release-checklist">
            <div className="@container/panel relative flex min-h-0 flex-1 justify-end">
                <WithCommands {...args} />
            </div>
        </ScreenAt>
    ),
    beforeEach({ msw }) {
        msw.use(...mockSession(sampleAssistantSession), ...mockAgentChoices([sampleAssistantChoice]))
    },
})

export const NewChat = meta.story({})

export const NewChatWithDraft = meta.story({
    args: { draft: { text: "Make the last step clearer.", onChange: fn() } },
})

export const Chat = meta.story({ args: { sessionId: sampleAssistantSession.session_id } })

export const ChatDeleted = meta.story({ args: { sessionId: "session-gone" } })

export const NotSetUpForAdmin = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockAgentChoices([]))
    },
})

export const NotSetUpForMember = meta.story({
    args: { canManageAgents: false },
    beforeEach({ msw }) {
        msw.use(...mockAgentChoices([]))
    },
})

export const Dark = meta.story({ ...Chat.input, globals: { theme: "dark" } })

export const Phone = meta.story({ ...Chat.input, globals: { viewport: { value: "mobile1", isRotated: false } } })

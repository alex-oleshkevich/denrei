import { Button } from "@denrei/kit/components/ui/button"
import { fn } from "storybook/test"
import { PanelFrame } from "@/test/screen-story"
import { sampleAgentChoices, sampleSessionDetails } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { SessionConversation } from "./SessionConversation"
import type { SessionDetail } from "./sessions-data"

const running = sampleSessionDetails.find(({ session_id }) => session_id === "session-1") as SessionDetail
const answered = fn(async () => undefined)

const meta = preview.meta({
    title: "Blocks/Sessions/SessionConversation",
    component: SessionConversation,
    args: {
        workspace: "acme",
        session: running,
        agents: sampleAgentChoices,
        actions: {
            onSend: answered,
            onSteer: answered,
            onChangeMessage: answered,
            onRemoveMessage: answered,
            onAnswer: answered,
            onRelease: answered,
            onSetOptions: answered,
        },
        newSession: { label: "New session", render: <button type="button" /> },
    },
    parameters: { layout: "fullscreen" },
    decorators: [
        (Story) => (
            <PanelFrame>
                <Story />
            </PanelFrame>
        ),
    ],
})

export const Running = meta.story({})

export const WithPrompts = meta.story({
    args: {
        beforeDock: (
            <Button variant="outline" size="sm" className="mb-2">
                What is missing?
            </Button>
        ),
    },
})

export const Closed = meta.story({ args: { session: { ...running, status: "closed" } } })

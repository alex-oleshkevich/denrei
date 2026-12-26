import { fn } from "storybook/test"
import { sampleOverview, sampleRenderLink } from "@/test/overview-samples"
import preview from "../../../.storybook/preview"
import { Briefing, NoWriter, WriterLine } from "./overview-blocks"
import type { TextBlock } from "./overview-data"

const overview = sampleOverview()
const writer = {
    workspace: "acme",
    authorName: "Claude",
    writtenAt: overview.written_at,
    agent: { name: "Claude", schedule: "Every weekday at 8:00" },
    canEdit: true,
    onWrite: fn(),
    onChoose: fn(),
}

const meta = preview.meta({
    title: "Blocks/Overview/Briefing",
    component: Briefing,
    args: {
        title: overview.title,
        texts: overview.blocks.slice(0, 2) as TextBlock[],
        renderLink: sampleRenderLink,
        children: null,
    },
    render: (args, { parameters }) => (
        <Briefing {...args}>
            <WriterLine {...writer} {...parameters.writer} />
        </Briefing>
    ),
})

export const Default = meta.story({})

export const Writing = meta.story({ parameters: { writer: { writingSessionId: "session-9" } } })

export const AgentOffline = meta.story({
    parameters: {
        writer: { problem: { text: "The computer that runs Claude is offline.", session_id: "session-1" } },
    },
})

export const LastRunFailed = meta.story({
    parameters: { writer: { problem: { text: "The last page could not be written.", session_id: "session-1" } } },
})

export const ReadOnly = meta.story({ parameters: { writer: { canEdit: false } } })

export const NoPageYet = meta.story({
    args: { title: null, texts: [] },
    parameters: { writer: { authorName: undefined, writtenAt: null } },
})

export const WorkspaceWriter = meta.story({ parameters: { writer: { isWorkspaceWriter: true } } })

export const WorkspaceWriterNotYet = meta.story({
    args: { title: null, texts: [], placeholder: "Claude writes this page on its next run." },
    parameters: { writer: { isWorkspaceWriter: true, authorName: undefined, writtenAt: null } },
})

export const AgentGone = meta.story({ parameters: { writer: { agent: undefined } } })

export const LongText = meta.story({
    args: {
        title: "Checkout is almost ready, guest invites wait for one answer from you, and the January release still holds its date if the receipt screen lands this week.",
        texts: [
            {
                type: "text",
                text: "The team finished [paying with a saved card](issue:MOB-41) yesterday and the tests pass on every phone we support. The receipt screen is the last piece: it shows the total, the card, the address and a link to the order, and it goes out by email as well.\n\nGuest invites slowed down because nobody has decided who may invite guests to a shared cart. Everything else moves on time.",
            },
        ],
    },
})

export const NoAgent = meta.story({
    render: () => <NoWriter workspace="acme" isProject={false} canEdit onChoose={fn()} />,
})

export const NoAgentInProject = meta.story({
    render: () => <NoWriter workspace="acme" isProject canEdit onChoose={fn()} />,
})

export const NoAgentReadOnly = meta.story({
    render: () => <NoWriter workspace="acme" isProject={false} canEdit={false} onChoose={fn()} />,
})

export const Dark = meta.story({ globals: { theme: "dark" } })

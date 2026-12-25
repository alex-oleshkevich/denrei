import { fn } from "storybook/test"
import { PanelFrame } from "@/test/screen-story"
import { sampleAgentChoices } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { NewSessionComposer } from "./NewSessionComposer"
import { StartView } from "./StartView"

const MOBILE = { viewport: { value: "mobile1", isRotated: false } }

const meta = preview.meta({
    title: "Blocks/Sessions/StartView",
    component: StartView,
    tags: ["autodocs"],
    args: {
        title: "Start a session",
        children: (
            <NewSessionComposer workspace="acme" agents={sampleAgentChoices} onStart={fn(async () => undefined)} />
        ),
    },
    decorators: [
        (Story) => (
            <PanelFrame>
                <Story />
            </PanelFrame>
        ),
    ],
})

export const Default = meta.story({})

export const WithDescription = meta.story({
    args: { title: "How can I help?", description: "Ask an agent about your work." },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: MOBILE })

import { Toaster } from "@denrei/kit/components/ui/toast"
import { fn } from "storybook/test"
import { ApiError } from "@/lib/api"
import { sampleProjects } from "@/test/sample-data"
import { mockUploads } from "@/test/session-handlers"
import { sampleAgentChoices } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { NewSessionComposer } from "./NewSessionComposer"

const MOBILE = { viewport: { value: "mobile1", isRotated: false } }
const TOO_LONG = "The text must not be longer than 100,000 characters."

const posted = fn()

const meta = preview.meta({
    title: "Blocks/Sessions/NewSessionComposer",
    component: NewSessionComposer,
    tags: ["autodocs"],
    args: {
        workspace: "acme",
        agents: sampleAgentChoices,
        onStart: fn(async () => undefined),
    },
    beforeEach({ msw }) {
        posted.mockClear()
        msw.use(...mockUploads(posted, "broken.png"))
    },
    decorators: [
        (Story) => (
            <Toaster>
                <div className="@container/panel mx-auto w-full max-w-2xl">
                    <Story />
                </div>
            </Toaster>
        ),
    ],
})

export const Default = meta.story({})

export const TabOrder = meta.story({})

export const WithProject = meta.story({
    args: { projectId: sampleProjects[1]?.project_id },
})

export const RunnerOffline = meta.story({})

export const NoRunner = meta.story({})

export const NoAgents = meta.story({
    args: { agents: [] },
})

export const WithAttachments = meta.story({})

export const SendWithAttachments = meta.story({})

export const AttachmentProblems = meta.story({})

export const SendBlockedByAttachmentProblem = meta.story({})

export const RemoveAttachment = meta.story({})

export const TooManyAttachments = meta.story({})

export const TwelveFilesAtOnce = meta.story({})

export const Sending = meta.story({
    args: { onStart: () => new Promise(() => undefined) },
})

export const SendFailed = meta.story({
    args: { onStart: fn(() => Promise.reject(new ApiError(422, "Invalid", { text: TOO_LONG }))) },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({
    globals: MOBILE,
    args: {
        agents: sampleAgentChoices.map((agent, index) => (index === 0 ? { ...agent, name: "LIVE-claude" } : agent)),
    },
})
export const Assistant = meta.story({
    args: { agents: [{ user_id: "assistant", name: "Reviewer", is_assistant: true, runner: null }] },
})

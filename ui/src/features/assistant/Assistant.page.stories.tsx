import { Toaster } from "@denrei/kit/components/ui/toast"
import { HttpResponse, http } from "msw"
import type { AgentChoice } from "@/features/sessions"
import { Route } from "@/routes/$workspace/assistant.index"
import { sampleUser } from "@/test/sample-data"
import { AppAt, ScreenAt, screen as screenParameters } from "@/test/screen-story"
import { mockAgentChoices, mockSessions } from "@/test/session-handlers"
import { sampleAgentChoices } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { AssistantPage } from "./AssistantPage"

const PROJECTS_URL = "/api/workspaces/:slug/projects"
const MOBILE = { viewport: { value: "mobile1", isRotated: false } }

const [, offlineCodex, builder] = sampleAgentChoices as [AgentChoice, AgentChoice, AgentChoice]

const meta = preview.meta({
    title: "Pages/Assistant/Assistant",
    component: AssistantPage,
    args: { workspace: "acme" },
    parameters: screenParameters,
    render: (args) => (
        <Toaster>
            <ScreenAt path="/acme/assistant">
                <AssistantPage {...args} />
            </ScreenAt>
        </Toaster>
    ),
    beforeEach({ msw }) {
        msw.use(...mockSessions([]), ...mockAgentChoices())
    },
})

export const Default = meta.story({})

export const InTheApp = meta.story({
    render: () => <AppAt to={Route.to} params={{ workspace: "acme" }} user={sampleUser} />,
})

export const NoAgents = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockAgentChoices([]))
    },
})

export const NoRunner = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockAgentChoices([builder]))
    },
})

export const Offline = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockAgentChoices([offlineCodex]))
    },
})

export const NoProjects = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(PROJECTS_URL, () => HttpResponse.json([])))
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: MOBILE })

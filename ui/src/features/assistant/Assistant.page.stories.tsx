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

const AGENT_CHOICES_URL = "/api/workspaces/:slug/agent-choices"
const PROJECTS_URL = "/api/workspaces/:slug/projects"
const MOBILE = { viewport: { value: "mobile1", isRotated: false } }

const [claude, , builder] = sampleAgentChoices as [AgentChoice, AgentChoice, AgentChoice]
const offlineClaude: AgentChoice = claude.runner
    ? { ...claude, runner: { ...claude.runner, is_online: false } }
    : claude

const agentChoices = (agents: AgentChoice[]) => http.get(AGENT_CHOICES_URL, () => HttpResponse.json(agents))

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
        msw.use(agentChoices([]))
    },
})

export const NoRunner = meta.story({
    beforeEach({ msw }) {
        msw.use(agentChoices([builder]))
    },
})

export const Offline = meta.story({
    beforeEach({ msw }) {
        msw.use(agentChoices([offlineClaude]))
    },
})

export const NoProjects = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(PROJECTS_URL, () => HttpResponse.json([])))
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: MOBILE })

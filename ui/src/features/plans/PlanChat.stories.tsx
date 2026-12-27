import { delay, HttpResponse, http } from "msw"
import { fn } from "storybook/test"
import { mockPlanReplies } from "@/test/plan-reply-handlers"
import { ScreenAt } from "@/test/screen-story"
import { mockAgentChoices, mockSession } from "@/test/session-handlers"
import { sampleSessionDetails } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { PlanChat } from "./PlanChat"
import { samplePlanSession } from "./plans-sample"

const SESSION_URL = "/api/workspaces/:slug/sessions/:session_id"
const working = sampleSessionDetails.filter(({ session_id }) => session_id === "session-1")

const meta = preview.meta({
    title: "Blocks/Plans/Plan chat",
    component: PlanChat,
    args: {
        workspace: "acme",
        planId: "plan-offline",
        sessionId: samplePlanSession.session_id,
        onStart: fn(async () => undefined),
        tab: "outline",
        selection: [],
        onSelect: fn(),
    },
    parameters: { layout: "fullscreen" },
    decorators: [
        (Story) => (
            <div className="mx-auto w-[360px] border-line-secondary border-x">
                <ScreenAt path="/acme/plans/plan-offline">
                    <Story />
                </ScreenAt>
            </div>
        ),
    ],
    beforeEach({ msw }) {
        msw.use(...mockPlanReplies([]), ...mockSession(samplePlanSession), ...mockAgentChoices())
    },
})

export const Waiting = meta.story({})

export const ChangedThePlan = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockPlanReplies(["plan-1"]))
    },
})

export const AgentWorking = meta.story({
    args: { sessionId: "session-1" },
    beforeEach({ msw }) {
        msw.use(...working.flatMap((session) => mockSession(session)))
    },
})

export const WithSelection = meta.story({
    args: {
        tab: "board",
        selection: [
            { item_id: "sticky-1", label: "How long do we keep saved deliveries?" },
            { item_id: "issue-map", label: "Show the map without a connection" },
        ],
    },
})

export const Closed = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockSession({ ...samplePlanSession, status: "closed" }))
    },
})

export const NoSession = meta.story({ args: { sessionId: null } })

export const NoAgents = meta.story({
    args: { sessionId: null },
    beforeEach({ msw }) {
        msw.use(...mockAgentChoices([]))
    },
})

export const Deleted = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(SESSION_URL, () => HttpResponse.json({ message: "Not found" }, { status: 404 })))
    },
})

export const Loading = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(SESSION_URL, async () => delay("infinite")))
    },
})

import { fn } from "storybook/test"
import { mockLoopPreview, withLoopQueries } from "@/features/loops/loops-sample"
import { overviewLoop } from "@/test/overview-samples"
import { sampleAgentChoices } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { OverviewWriterDialog } from "./OverviewWriterDialog"

const defaults = {
    agent_id: sampleAgentChoices[0]?.user_id ?? "",
    recurrence: overviewLoop.recurrence,
    starts_on: overviewLoop.starts_on,
    instructions:
        "Write the Denrei Overview of Mobile app (MOB). Say in plain words what changed and what matters now, for a busy owner. No technical detail. Keep it short: a title of one sentence, one to three short texts, then the news, goals, pull requests and releases that matter today. On a quiet day write little.",
}

const meta = preview.meta({
    title: "Blocks/Overview/Who writes this page",
    component: OverviewWriterDialog,
    args: {
        workspace: "acme",
        timeZone: "Europe/Warsaw",
        isFirst: false,
        defaults,
        agents: sampleAgentChoices,
        agentsState: "ready",
        onRetryAgents: fn(),
        onSave: fn(async () => undefined),
        onOpenChange: fn(),
    },
    decorators: [withLoopQueries("contents")],
    beforeEach({ msw }) {
        msw.use(mockLoopPreview())
    },
})

export const Default = meta.story({})

export const FirstTime = meta.story({ args: { isFirst: true } })

export const NoAgents = meta.story({ args: { agents: [], defaults: { ...defaults, agent_id: "" } } })

export const Dark = meta.story({ globals: { theme: "dark" } })

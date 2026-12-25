import { sampleOverview, sampleProjectNames } from "@/test/overview-samples"
import preview from "../../../.storybook/preview"
import { GoalList } from "./overview-blocks"

const { epics, waiting } = sampleOverview()

const meta = preview.meta({
    title: "Blocks/Overview/Goals",
    component: GoalList,
    args: {
        workspace: "acme",
        epics,
        waitingEpicIds: new Set(waiting.flatMap((item) => (item.kind === "review" && item.epic_id) || [])),
        projectNames: sampleProjectNames,
    },
    decorators: [(Story) => <div className="max-w-56">{Story()}</div>],
})

export const Default = meta.story({})

export const OneProject = meta.story({
    args: { epics: epics.filter(({ project_key }) => project_key === "MOB"), projectNames: undefined },
})

export const LongText = meta.story({
    args: {
        projectNames: undefined,
        epics: [
            {
                epic_id: "epic-long",
                project_key: "MOB",
                title: "Let guests check out without an account and keep their card for the next order",
                state: "in_progress",
                done_count: 4,
                total_count: 11,
            },
        ],
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

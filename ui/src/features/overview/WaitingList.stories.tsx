import { sampleOverview, sampleProjectNames } from "@/test/overview-samples"
import preview from "../../../.storybook/preview"
import { WaitingList } from "./overview-blocks"

const { waiting } = sampleOverview()
const many = Array.from({ length: 3 }, (_, round) =>
    waiting.map((item) =>
        item.kind === "review"
            ? { ...item, issue_key: `${item.issue_key}${round}` }
            : { ...item, session_id: `${item.session_id}-${round}` },
    ),
).flat()

const meta = preview.meta({
    title: "Blocks/Overview/Waiting",
    component: WaitingList,
    args: {
        workspace: "acme",
        waiting,
        projectNames: sampleProjectNames,
    },
})

export const Default = meta.story({})

export const OneProject = meta.story({ args: { projectNames: undefined } })

export const ShowMore = meta.story({ args: { waiting: many } })

export const NothingWaits = meta.story({ args: { waiting: [] } })

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

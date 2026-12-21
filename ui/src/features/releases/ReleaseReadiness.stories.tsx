import { daysFromToday } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { ReleaseReadiness } from "./ReleaseReadiness"
import { LONG_TEXT, longIssueRef, sampleReasons } from "./releases-sample"

const meta = preview.meta({
    title: "Blocks/Releases/Release readiness",
    component: ReleaseReadiness,
    args: { reasons: sampleReasons, target_date: daysFromToday(2) },
})

export const NotReady = meta.story({})
export const Ready = meta.story({ args: { reasons: [] } })
export const NoIssues = meta.story({ args: { reasons: [{ kind: "no_issues" }] } })
export const PastTargetDate = meta.story({ args: { reasons: [], target_date: daysFromToday(-3) } })
export const LongContent = meta.story({
    args: {
        target_date: daysFromToday(-3),
        reasons: [...sampleReasons, { kind: "open_epic", epic_id: "e9", title: LONG_TEXT, issues: [longIssueRef] }],
    },
})
export const Dark = meta.story({ globals: { theme: "dark" } })
export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

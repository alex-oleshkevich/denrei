import preview from "../../../.storybook/preview"
import { type ReleaseEpicData, ReleaseEpics } from "./ReleaseEpics"
import { LONG_TEXT, longIssueRef, outsideIssues, sampleLink } from "./releases-sample"

const epics: ReleaseEpicData[] = [
    {
        epic_id: "e1",
        title: "Offline sync",
        hue: "teal",
        completed_issues: 3,
        counted_issues: 4,
        outside_open_issues: outsideIssues,
        link: sampleLink("e1"),
    },
    {
        epic_id: "e2",
        title: "Onboarding refresh",
        hue: "green",
        completed_issues: 5,
        counted_issues: 5,
        outside_open_issues: [],
        link: sampleLink("e2"),
    },
]

const meta = preview.meta({
    title: "Blocks/Releases/Release epics",
    component: ReleaseEpics,
    args: { epics },
})

export const Default = meta.story({})
export const Empty = meta.story({ args: { epics: [] } })
export const LongContent = meta.story({
    args: {
        epics: [
            ...epics,
            {
                epic_id: "e3",
                title: LONG_TEXT,
                hue: "purple",
                completed_issues: 1,
                counted_issues: 9,
                outside_open_issues: [...outsideIssues, longIssueRef],
                link: sampleLink("e3"),
            },
        ],
    },
})
export const Dark = meta.story({ globals: { theme: "dark" } })
export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

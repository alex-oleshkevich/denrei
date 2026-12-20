import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { ReleaseEpics } from "./ReleaseEpics"
import { epicOfflineSync, LONG_NAME, sampleReleaseEpics } from "./releases-sample"

const meta = preview.meta({
    title: "Blocks/Releases/Epics",
    component: ReleaseEpics,
    args: { epics: sampleReleaseEpics, onRetry: fn() },
})

export const Default = meta.story({})
export const Empty = meta.story({ args: { epics: [] } })
export const Loading = meta.story({ args: { epics: [], isLoading: true } })
export const ErrorState = meta.story({ args: { epics: [], error: "Request failed (500)" } })
export const LongContent = meta.story({
    args: {
        epics: [
            {
                ...epicOfflineSync,
                title: LONG_NAME,
                outside_open_issues: [
                    { issue_id: "x1", key: "MOB-201", title: LONG_NAME },
                    { issue_id: "x2", key: "MOB-202", title: "Audit retry metrics across all regions" },
                ],
            },
        ],
    },
})
export const Narrow = meta.story({
    decorators: [
        (Story) => (
            <div className="@container/panel w-[375px]">
                <Story />
            </div>
        ),
    ],
})
export const Dark = meta.story({ globals: { theme: "dark" } })

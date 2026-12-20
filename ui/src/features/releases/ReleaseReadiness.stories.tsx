import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { ReleaseReadiness } from "./ReleaseReadiness"
import { LONG_NAME, sampleNotReadyReasons } from "./releases-sample"

const meta = preview.meta({
    title: "Blocks/Releases/Readiness",
    component: ReleaseReadiness,
    args: { stage: "in_progress", readiness: { reasons: [] }, onRetry: fn() },
})

export const Ready = meta.story({})
export const NotReady = meta.story({
    args: { readiness: { reasons: sampleNotReadyReasons, past_target_date: "2026-12-01" } },
})
export const PastTargetDateWarning = meta.story({
    args: { readiness: { reasons: [], past_target_date: "2026-12-01" } },
})
export const Empty = meta.story({ args: { readiness: { reasons: [{ kind: "no_issues" }] } } })
export const ReleasedHidden = meta.story({ args: { stage: "released" } })
export const Loading = meta.story({ args: { isLoading: true } })
export const ErrorState = meta.story({ args: { error: "Request failed (500)" } })
export const LongContent = meta.story({
    args: {
        readiness: {
            reasons: [
                { kind: "open_issue", key: "MOB-301", title: LONG_NAME },
                {
                    kind: "epic_not_done",
                    epic_id: "e-long",
                    title: LONG_NAME,
                    outside_issues: [{ issue_id: "x1", key: "MOB-302", title: LONG_NAME }],
                },
            ],
        },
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
export const Dark = meta.story({ ...NotReady.input, globals: { theme: "dark" } })

import { fn } from "storybook/test"
import { ApiError } from "@/lib/api"
import preview from "../../../.storybook/preview"
import { ReleaseDialog } from "./ReleaseDialog"
import { issueRef, LONG_TEXT, longIssueRef, sampleReasons } from "./releases-sample"

const unfinished = [
    issueRef("i14", "MOB-14", "Fix crash on cold start"),
    issueRef("i21", "MOB-21", "Show the release banner on the landing page"),
]
const manyUnfinished = Array.from({ length: 40 }, (_, index) =>
    issueRef(`m${index}`, `MOB-${index + 300}`, "Retry backoff after reconnect"),
)
const nextReleaseLabel = "3.3 · January"

const meta = preview.meta({
    title: "Blocks/Releases/Release dialog",
    component: ReleaseDialog,
    args: {
        release: { version: "3.2", name: "December" },
        reasons: [],
        unfinished: [],
        nextReleaseLabel,
        onOpenChange: fn(),
        onRelease: fn(),
    },
})

export const Ready = meta.story({})
export const NotReady = meta.story({ args: { reasons: sampleReasons } })
export const MoveUnfinished = meta.story({ args: { unfinished } })
export const AppsNotLive = meta.story({ args: { unfinished, appsNotLive: ["iOS", "Android"] } })
export const NoNextRelease = meta.story({ args: { unfinished, nextReleaseLabel: null } })
export const ManyUnfinished = meta.story({ args: { unfinished: manyUnfinished } })
export const CheckingReadiness = meta.story({ args: { isChecking: true } })
export const Releasing = meta.story({ args: { unfinished, isPending: true } })
export const TargetRefused = meta.story({
    args: {
        unfinished,
        error: new ApiError(422, "The given data was invalid.", {
            move_unfinished_to: "Choose another planned release of this project.",
        }),
    },
})
export const DateRefused = meta.story({
    args: {
        error: new ApiError(422, "The given data was invalid.", {
            released_on: "The release date can be at most one day after today.",
        }),
    },
})
export const NetworkError = meta.story({ args: { unfinished, error: new TypeError("Failed to fetch") } })
export const LongContent = meta.story({
    args: {
        release: { version: "2026.12.20-rc.12", name: LONG_TEXT },
        reasons: [...sampleReasons, { kind: "open_epic", epic_id: "e9", title: LONG_TEXT, issues: [longIssueRef] }],
        unfinished: [longIssueRef, ...unfinished],
        nextReleaseLabel: `3.3 · ${LONG_TEXT}`,
    },
})
export const Dark = meta.story({ args: { reasons: sampleReasons, unfinished }, globals: { theme: "dark" } })
export const Mobile = meta.story({
    args: { reasons: sampleReasons, unfinished },
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

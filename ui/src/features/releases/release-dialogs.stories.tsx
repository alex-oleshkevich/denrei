import { fn } from "storybook/test"
import { ApiError } from "@/lib/api"
import { sampleApps, sampleReleaseViews } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import {
    ChangeAppsDialog,
    ChangeVersionDialog,
    LiveDeliveryDialog,
    type LiveDeliveryDialogProps,
    RenameReleaseDialog,
    TargetDateDialog,
} from "./release-dialogs"
import { issueRef, LONG_TEXT, longIssueRef } from "./releases-sample"

const release = sampleReleaseViews[0] as (typeof sampleReleaseViews)[number]
const longRelease = { ...release, version: "2026.12.20-rc.12", name: LONG_TEXT }
const taken = new ApiError(409, "Version 3.3 is already used by another release.")

const meta = preview.meta({
    title: "Blocks/Releases/Release edit dialogs",
    component: ChangeVersionDialog,
    args: { release, onSubmit: fn(), onClose: fn() },
})

export const ChangeVersion = meta.story({})
export const VersionTaken = meta.story({ args: { error: taken } })
export const Saving = meta.story({ args: { isPending: true } })
export const LongContent = meta.story({ args: { release: longRelease } })
export const Rename = meta.story({
    render: () => <RenameReleaseDialog release={release} onSubmit={fn()} onClose={fn()} />,
})
export const SetTargetDate = meta.story({
    render: () => <TargetDateDialog release={release} onSubmit={fn()} onClose={fn()} />,
})
export const NoTargetDate = meta.story({
    render: () => <TargetDateDialog release={{ ...release, target_date: null }} onSubmit={fn()} onClose={fn()} />,
})
export const ChangeApps = meta.story({
    render: () => <ChangeAppsDialog release={release} apps={sampleApps} onSubmit={fn()} onClose={fn()} />,
})
export const ProjectWithoutApps = meta.story({
    render: () => <ChangeAppsDialog release={release} apps={[]} onSubmit={fn()} onClose={fn()} />,
})
export const AppsRefused = meta.story({
    render: () => (
        <ChangeAppsDialog
            release={release}
            apps={sampleApps}
            error={new ApiError(422, "The given data was invalid.", { apps: "Each app must have a valid ID." })}
            onSubmit={fn()}
            onClose={fn()}
        />
    ),
})
export const Dark = meta.story({ globals: { theme: "dark" } })
export const Mobile = meta.story({
    render: () => <ChangeAppsDialog release={release} apps={sampleApps} onSubmit={fn()} onClose={fn()} />,
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

const liveDelivery = (args: Partial<LiveDeliveryDialogProps>) => (
    <LiveDeliveryDialog
        release={release}
        appName="iOS"
        unfinished={[
            issueRef("i14", "MOB-14", "Fix crash on cold start"),
            issueRef("i21", "MOB-21", "Show the release banner on the landing page"),
        ]}
        nextReleaseLabel="3.3 · January"
        onOpenChange={fn()}
        onConfirm={fn()}
        {...args}
    />
)

export const LiveDeliveryMoves = meta.story({ render: () => liveDelivery({}) })
export const LiveDeliveryStays = meta.story({ render: () => liveDelivery({ nextReleaseLabel: null }) })
export const LiveDeliveryLongContent = meta.story({
    render: () =>
        liveDelivery({
            release: longRelease,
            appName: LONG_TEXT,
            unfinished: [longIssueRef],
            nextReleaseLabel: `3.3 · ${LONG_TEXT}`,
        }),
})

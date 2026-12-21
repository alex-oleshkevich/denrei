import { fn } from "storybook/test"
import { ApiError } from "@/lib/api"
import { sampleApps, sampleReleaseViews } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { ChangeAppsDialog, ChangeVersionDialog, RenameReleaseDialog, TargetDateDialog } from "./release-dialogs"
import { LONG_TEXT } from "./releases-sample"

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

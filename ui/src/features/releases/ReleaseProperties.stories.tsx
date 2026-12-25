import { fn } from "storybook/test"
import { daysFromToday } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { ReleaseProperties } from "./ReleaseProperties"
import { canceledRelease, inProgressRelease, LONG_TEXT, plannedRelease, releasedRelease } from "./releases-sample"

const release = { ...inProgressRelease, deleted_at: null }
const apps = [
    { app_id: "web", name: "Web", version: "3.2", live_version: "3.1" },
    { app_id: "ios", name: "iOS", version: "3.2", live_version: null },
]

const meta = preview.meta({
    title: "Blocks/Releases/Release properties",
    component: ReleaseProperties,
    args: {
        release,
        apps,
        wrapStatus: (trigger) => trigger,
        onTargetDateChange: fn(),
        onChangeApps: fn(),
    },
    decorators: [
        (Story) => (
            <div className="max-w-[320px]">
                <Story />
            </div>
        ),
    ],
})

export const CodeFreeze = meta.story({})
export const Planned = meta.story({ args: { release: { ...plannedRelease, deleted_at: null } } })
export const Released = meta.story({ args: { release: { ...releasedRelease, deleted_at: null } } })
export const Canceled = meta.story({ args: { release: { ...canceledRelease, deleted_at: null } } })
export const Trashed = meta.story({
    args: { release: { ...release, deleted_at: `${daysFromToday(-2)}T10:00:00Z` }, wrapStatus: undefined },
})
export const NoApps = meta.story({ args: { apps: [] } })
export const LongContent = meta.story({
    args: { apps: [{ app_id: "web", name: LONG_TEXT, version: "2026.12.20-rc.12", live_version: "2026.12.1" }] },
})

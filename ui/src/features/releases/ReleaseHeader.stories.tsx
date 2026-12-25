import preview from "../../../.storybook/preview"
import { ReleaseHeader } from "./ReleaseHeader"
import { canceledRelease, inProgressRelease, LONG_TEXT, plannedRelease, releasedRelease } from "./releases-sample"

const meta = preview.meta({
    title: "Blocks/Releases/Release header",
    component: ReleaseHeader,
    args: { release: inProgressRelease },
})

export const CodeFreeze = meta.story({})
export const Changeable = meta.story({ args: { wrapStatus: (trigger) => trigger } })
export const PlannedWithoutName = meta.story({ args: { release: plannedRelease } })
export const Released = meta.story({ args: { release: releasedRelease } })
export const Canceled = meta.story({ args: { release: canceledRelease } })
export const LongContent = meta.story({
    args: { release: { ...inProgressRelease, version: "2026.12.20-rc.12", name: LONG_TEXT } },
})
export const Dark = meta.story({ globals: { theme: "dark" } })
export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

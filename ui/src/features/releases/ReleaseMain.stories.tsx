import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { ReleaseMain } from "./ReleaseMain"
import { LONG_TEXT } from "./releases-sample"

const release = {
    release_id: "r1",
    version: "3.2",
    name: "December",
    release_notes: "You can now work offline.",
    deleted_at: null,
}

const meta = preview.meta({
    title: "Blocks/Releases/Release main",
    component: ReleaseMain,
    args: { release, completed: 4, counted: 6, onChange: fn(async () => {}), onRestore: fn() },
})

export const Default = meta.story({})
export const NoName = meta.story({
    args: { release: { ...release, name: null, release_notes: "" }, completed: 0, counted: 0 },
})
export const Trashed = meta.story({ args: { release: { ...release, deleted_at: "2026-12-01T10:00:00Z" } } })
export const LongContent = meta.story({
    args: { release: { ...release, version: "2026.12.20-rc.12", name: LONG_TEXT, release_notes: LONG_TEXT } },
})

import { fn } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { LabelsTabs } from "./LabelsTabs"

const meta = preview.meta({
    title: "Blocks/Labels/Labels tabs",
    component: LabelsTabs,
    args: { search: {}, onSearchChange: fn() },
})

export const Default = meta.story({})
export const Trashed = meta.story({ args: { search: { trashed: true } } })
export const Dark = meta.story({ args: { search: { trashed: true } }, globals: { theme: "dark" } })
export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

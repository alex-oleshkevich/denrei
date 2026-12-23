import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { ReleasesToolbar } from "./ReleasesToolbar"

const meta = preview.meta({
    title: "Blocks/Releases/Releases toolbar",
    component: ReleasesToolbar,
    args: { search: {}, query: "", onQueryChange: fn(), onSearchChange: fn() },
})

export const Default = meta.story({})
export const Trashed = meta.story({ args: { search: { state: "trashed" } } })
export const Searched = meta.story({ args: { query: "3.2" } })
export const Dark = meta.story({ globals: { theme: "dark" } })
export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

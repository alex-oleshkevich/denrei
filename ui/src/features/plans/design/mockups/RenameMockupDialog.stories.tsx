import { fn } from "storybook/test"
import preview from "../../../../../.storybook/preview"
import { RenameMockupDialog } from "./RenameMockupDialog"

const meta = preview.meta({
    title: "Blocks/Plans/Mockups/Rename dialog",
    component: RenameMockupDialog,
    args: { name: "Queued actions", onRename: fn(async () => true), onClose: fn() },
})

export const Default = meta.story({})

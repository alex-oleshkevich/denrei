import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { AddLinkDialog } from "./add-link-dialog"

const onAdd = fn()

const meta = preview.meta({
    title: "Components/Add link dialog",
    tags: ["autodocs"],
    component: AddLinkDialog,
    args: { open: true, onOpenChange: fn(), onAdd },
    beforeEach: () => onAdd.mockClear(),
})

export const Open = meta.story({})

export const AddsWithTheSiteNameByDefault = meta.story({})

export const KeepsTheTypedName = meta.story({})

export const RejectsOtherSchemes = meta.story({})

import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { DeleteEnvironmentDialog } from "./environment-dialogs"
import { livePreview, production } from "./environments-sample"

const meta = preview.meta({
    title: "Blocks/Environments/Delete environment dialog",
    component: DeleteEnvironmentDialog,
    args: { environment: production, onConfirm: fn(), onClose: fn() },
})

export const DeleteEnvironment = meta.story({})
export const DeletePreview = meta.story({ args: { environment: livePreview } })
export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

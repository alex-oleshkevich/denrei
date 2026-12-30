import { fn } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { ProviderDialog } from "./ProviderDialog"

const meta = preview.meta({
    title: "Blocks/Settings/Provider dialog",
    component: ProviderDialog,
    args: { onAdd: fn(), onClose: fn() },
})
export const Open = meta.story({})
export const ReplaceKey = meta.story({
    args: { provider: { provider_id: "p", name: "Team", kind: "openai", base_url: null } },
})

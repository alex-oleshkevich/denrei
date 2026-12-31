import { fn } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { ProviderDialog } from "./ProviderDialog"

const meta = preview.meta({
    title: "Blocks/Settings/Provider dialog",
    component: ProviderDialog,
    args: { onSave: fn(), onClose: fn() },
})
export const Open = meta.story({})
export const Edit = meta.story({
    args: { provider: { provider_id: "p", name: "Team", kind: "openai", base_url: null } },
})
export const EditCompatible = meta.story({
    args: {
        provider: {
            provider_id: "p",
            name: "Local",
            kind: "openai_compatible",
            base_url: "https://llm.example.com/v1",
        },
    },
})

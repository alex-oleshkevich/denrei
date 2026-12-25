import { useState } from "react"
import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { AppDialog } from "./app-dialogs"
import { DeliveryPresetField } from "./DeliveryPresetField"

const meta = preview.meta({
    title: "Blocks/Apps/Delivery preset",
    component: DeliveryPresetField,
    args: { value: "web", onChange: fn() },
    render: function InNewAppDialog(args) {
        const [preset, setPreset] = useState(args.value)
        return (
            <AppDialog onSubmit={fn()} onClose={fn()}>
                <DeliveryPresetField value={preset} onChange={setPreset} />
            </AppDialog>
        )
    },
})

export const WebOrServer = meta.story({})
export const AppStore = meta.story({ args: { value: "store" } })

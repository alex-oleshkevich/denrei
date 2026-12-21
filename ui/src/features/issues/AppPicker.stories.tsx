import { Button } from "@denrei/kit/components/ui/button"
import { useState } from "react"
import { fn } from "storybook/test"
import { sampleApps } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { AppPicker, type AppPickerProps, appNames } from "./AppPicker"

function Stateful(args: AppPickerProps) {
    const [value, setValue] = useState(args.value)
    return (
        <AppPicker
            {...args}
            value={value}
            onChange={(next) => {
                args.onChange(next)
                setValue(next)
            }}
        >
            <Button variant="outline">{appNames(value, args.apps).join(", ") || "No apps"}</Button>
        </AppPicker>
    )
}

const selected = sampleApps.slice(0, 2).map((app) => app.app_id)

const meta = preview.meta({
    title: "Blocks/Issues/App picker",
    tags: ["autodocs"],
    component: AppPicker,
    args: { value: selected, apps: sampleApps, onChange: fn(), children: <button type="button">Apps</button> },
    parameters: { layout: "padded" },
    render: (args) => <Stateful {...args} />,
})

const shownOpen = { docs: { story: { inline: false, iframeHeight: "360px" } } }

export const Default = meta.story({})

export const Open = meta.story({ args: { open: true }, parameters: shownOpen })

export const OpenDark = meta.story({ ...Open.input, globals: { theme: "dark" } })

export const NoneSelected = meta.story({ args: { open: true, value: [] }, parameters: shownOpen })

export const NoApps = meta.story({ args: { open: true, value: [], apps: [] }, parameters: shownOpen })

export const LongNames = meta.story({
    args: {
        open: true,
        apps: sampleApps.map((app) => ({ ...app, name: `${app.name} for the field service teams in every region` })),
    },
    parameters: shownOpen,
})

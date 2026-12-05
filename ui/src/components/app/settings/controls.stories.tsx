import { useState } from "react"
import { fn } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { Checkbox, CommitInput, Field, inputClass } from "./controls"

const meta = preview.meta({ title: "Components/App/Settings/Controls", parameters: { layout: "padded" } })

const longName = "Featherstonehaugh-Wolcott Interplanetary Logistics and Freight Forwarding Cooperative"

export const CommitInputs = meta.story({
    render: () => (
        <div className="flex flex-col gap-4">
            <CommitInput value="Acme" label="Workspace name" onCommit={fn()} />
            <CommitInput value="acme" label="Workspace URL" prefix="denrei.app/" onCommit={fn()} />
            <CommitInput value="" label="Empty name" placeholder="Workspace name" onCommit={fn()} />
            <CommitInput value={longName} label="Long name" onCommit={fn()} />
        </div>
    ),
})

/** Type a single character to see the error; it is not committed. */
export const CommitInputError = meta.story({
    render: () => (
        <CommitInput
            value="Acme"
            label="Workspace name"
            onCommit={fn()}
            validate={(draft) => (draft.length < 2 ? "Too short" : undefined)}
        />
    ),
    play: async ({ canvas, userEvent }) => {
        const input = canvas.getByLabelText("Workspace name")
        await userEvent.clear(input)
        await userEvent.type(input, "A")
    },
})

export const Checkboxes = meta.story({
    render: function Render() {
        const [checked, setChecked] = useState(true)
        return (
            <div className="flex flex-col gap-3 text-ui">
                <div className="flex items-center gap-2">
                    <Checkbox checked={checked} onChange={setChecked} label="Remember me" />
                    <span aria-hidden>Remember me</span>
                </div>
                <div className="flex items-center gap-2">
                    <Checkbox checked={false} onChange={fn()} label="Unchecked" />
                    <span aria-hidden>Unchecked</span>
                </div>
                <div className="flex items-center gap-2">
                    <Checkbox checked disabled onChange={fn()} label="Disabled" />
                    <span aria-hidden>Disabled</span>
                </div>
            </div>
        )
    },
})

export const Fields = meta.story({
    render: () => (
        <div className="flex w-80 flex-col gap-4">
            <Field label="Name" hint="Shown to teammates">
                <input aria-label="Name" defaultValue="Acme" className={inputClass} />
            </Field>
            <Field label="Roles" group hint="Pick one">
                <span className="text-ui">Several controls go here</span>
            </Field>
        </div>
    ),
})

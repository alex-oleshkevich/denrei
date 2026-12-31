import { useState } from "react"
import preview from "../../../.storybook/preview"
import { AddField } from "./add-field"

const meta = preview.meta({
    component: AddField,
    title: "Components/Add field",
    tags: ["autodocs"],
    args: { label: "Add a step", onAdd: () => {} },
    render: function Render(args) {
        const [steps, setSteps] = useState<string[]>([])
        return (
            <div className="w-96 text-ui">
                {steps.map((step) => (
                    <p key={step}>{step}</p>
                ))}
                <AddField {...args} onAdd={(step) => setSteps((current) => [...current, step])} />
            </div>
        )
    },
})

export const Default = meta.story()

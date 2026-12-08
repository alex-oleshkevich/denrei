import { expect, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./collapsible"

const meta = preview.meta({
    component: Collapsible,
    title: "Primitives/Collapsible",
    tags: ["autodocs"],
    render: (args) => (
        <Collapsible {...args} className="w-72">
            <CollapsibleTrigger>Details</CollapsibleTrigger>
            <CollapsibleContent>Hidden until opened.</CollapsibleContent>
        </Collapsible>
    ),
})

export const Default = meta.story({
    play: async ({ canvas, userEvent }) => {
        const trigger = canvas.getByRole("button", { name: "Details" })
        await expect(trigger).toHaveAttribute("aria-expanded", "false")
        await userEvent.click(trigger)
        await waitFor(() => expect(canvas.getByText("Hidden until opened.")).toBeVisible())
    },
})

import { PlusIcon } from "lucide-react"
import { expect, screen } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Button } from "./button"
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip"

const meta = preview.meta({
    component: TooltipContent,
    title: "Primitives/Tooltip",
    tags: ["autodocs"],
    args: { children: "New issue" },
    render: (args) => (
        <Tooltip>
            <TooltipTrigger render={<Button variant="ghost" size="icon" aria-label="New issue" />}>
                <PlusIcon />
            </TooltipTrigger>
            <TooltipContent {...args} />
        </Tooltip>
    ),
})

export const Default = meta.story({
    play: async ({ canvas, userEvent }) => {
        // Keyboard focus opens the tooltip, like hover does.
        await userEvent.tab()
        await expect(canvas.getByRole("button", { name: "New issue" })).toHaveFocus()
        await expect(
            await screen.findByText("New issue", { selector: "[data-slot=tooltip-content]" }),
        ).toBeInTheDocument()
    },
})

/** Rendered open, for visual review. */
export const Open = meta.story({
    render: (args) => (
        <div className="p-4">
            <Tooltip open>
                <TooltipTrigger render={<Button variant="outline" />}>Hover me</TooltipTrigger>
                <TooltipContent {...args} />
            </Tooltip>
        </div>
    ),
})

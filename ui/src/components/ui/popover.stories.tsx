import { expect, screen, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Button } from "./button"
import { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger } from "./popover"

const meta = preview.meta({
    component: PopoverContent,
    title: "Primitives/Popover",
    tags: ["autodocs"],
    render: () => (
        <Popover>
            <PopoverTrigger render={<Button variant="outline" />}>Details</PopoverTrigger>
            <PopoverContent>
                <PopoverHeader>
                    <PopoverTitle>Limit</PopoverTitle>
                    <PopoverDescription>Maximum items shown.</PopoverDescription>
                </PopoverHeader>
            </PopoverContent>
        </Popover>
    ),
})

export const Default = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Details" }))
        await waitFor(async () => expect(await screen.findByRole("dialog", { name: "Limit" })).toBeVisible())
    },
})

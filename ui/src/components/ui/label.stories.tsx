import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Input } from "./input"
import { Label } from "./label"

const meta = preview.meta({ component: Label, title: "Primitives/Label", tags: ["autodocs"] })

export const WithInput = meta.story({
    render: () => (
        <div className="flex max-w-md flex-col gap-2">
            <Label htmlFor="title">Title</Label>
            <Input id="title" />
        </div>
    ),
    play: async ({ canvas }) => {
        await expect(canvas.getByLabelText("Title")).toBeVisible()
    },
})

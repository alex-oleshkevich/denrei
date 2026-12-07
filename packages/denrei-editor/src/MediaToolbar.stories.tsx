import { Download, Trash2 } from "lucide-react"
import { expect } from "storybook/test"
import preview from "../.storybook/preview"
import { ToolButton, ToolbarFrame, ToolLink } from "./MediaToolbar"

const meta = preview.meta({
    title: "Components/Media toolbar",
    tags: ["autodocs"],
    component: ToolbarFrame,
    args: {
        isOverlay: false,
        children: (
            <>
                <ToolLink label="Download file" href="#file" download="file.pdf">
                    <Download />
                </ToolLink>
                <ToolButton label="Delete file">
                    <Trash2 />
                </ToolButton>
            </>
        ),
    },
})

export const Default = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.tab()
        await expect(canvas.getByRole("link", { name: "Download file" })).toHaveFocus()
        await userEvent.tab()
        await expect(canvas.getByRole("button", { name: "Delete file" })).toHaveFocus()
    },
})

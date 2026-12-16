import { Download, Trash2 } from "lucide-react"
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

export const Default = meta.story({})

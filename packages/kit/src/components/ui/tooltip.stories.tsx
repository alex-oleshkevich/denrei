import { PlusIcon } from "lucide-react"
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

export const Default = meta.story({})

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
